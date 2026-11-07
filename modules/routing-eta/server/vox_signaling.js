// WebRTC signaling for VOX (Person D).
// Socket.io /vox namespace. Relays SDP offers/answers + ICE candidates + voice_active.
//
// Security: the namespace requires a verified Firebase ID token (handshake
// auth.token). A socket may only join the voice room of a group its uid belongs
// to, and may only address peers that are in that same room (a socket id is
// itself a room name, so unchecked targetId = eavesdropping/injection into any
// connected client).

import { parseGroupId } from './security/validation.js';
import {
  createSecurityContext,
  socketAuthMiddleware,
  onSocketConnected,
  allow,
  memberOf,
  ack,
} from './security/sockets.js';
import { loadSecurityConfig } from './security/config.js';
import { createAuthFailLimiter } from './security/http.js';

export const VOX_ROOM = (groupId) => `vox:${groupId}`;
const MAX_SIGNAL_BYTES = 16 * 1024;

function boundedSignal(v) {
  if (v === undefined || v === null) return false;
  try {
    return JSON.stringify(v).length <= MAX_SIGNAL_BYTES;
  } catch {
    return false;
  }
}

export function setupVoxSignaling(namespace, ctx) {
  if (!ctx) {
    const config = loadSecurityConfig();
    ctx = createSecurityContext(config, createAuthFailLimiter(config.limits));
  }
  namespace.use(socketAuthMiddleware(ctx));

  // Presence roster: socketId -> verified uid, so mesh peers carry the app-level
  // riderId without trusting any client-supplied id. Entries are added on connect
  // and dropped on disconnect.
  const roster = new Map();
  // Verified presence of one room, minus a socket (own id or a leaver).
  const rosterOf = (groupId, excludeSocketId) => {
    const out = [];
    for (const sid of namespace.adapter.rooms.get(VOX_ROOM(groupId)) ?? []) {
      if (sid !== excludeSocketId) out.push({ riderId: roster.get(sid), socketId: sid });
    }
    return out;
  };
  namespace.on('connection', (socket) => {
    if (!roster.has(socket.id)) roster.set(socket.id, socket.data.uid);

    // Dev observability: log every inbound signalling event except ICE (too chatty).
    socket.onAny((event, ...args) => {
      if (event === 'ice') return;
      const first = args[0];
      const shown = typeof first === 'object' && first !== null ? JSON.stringify(first).slice(0, 90) : String(first);
      console.log('[vox] event uid=%s %s %s', socket.data.uid, event, shown);
    });

    const broadcastPeerEvent = (room, event) => {
      if (!namespace.adapter.rooms.get(room)) return;
      namespace.to(room).emit(event, { riderId: roster.get(socket.id), socketId: socket.id });
    };

    const enqueue = onSocketConnected(ctx, socket);

    socket.on('join', (groupIdArg, cb) => {
      if (!allow(ctx, socket, 'join')) return ack(cb, { ok: false, error: 'rate_limited' });
      const groupId = parseGroupId(groupIdArg);
      if (!groupId) {
        ctx.stats.invalid_payload += 1;
        return ack(cb, { ok: false, error: 'invalid' });
      }
      enqueue(async () => {
        if (!(await memberOf(groupId, socket.data.uid))) {
          ctx.stats.join_denied += 1;
          console.warn('[vox] join denied: not a group member');
          return ack(cb, { ok: false, error: 'forbidden' });
        }
        if (socket.data.groupId && socket.data.groupId !== groupId) {
          broadcastPeerEvent(VOX_ROOM(socket.data.groupId), 'peer-left');
          socket.leave(VOX_ROOM(socket.data.groupId));
        }
        const room = VOX_ROOM(groupId);
        // Roster payload for the joiner: who is already in the room (uid + socketId).
        // Values come from the verified handshake uid only.
        const peers = rosterOf(groupId, socket.id);
        socket.join(room);
        socket.data.groupId = groupId;
        // Tell the joiner who is already in the room, and the room that a member
        // joined (own socket excluded). riderId is always the verified uid.
        console.log('[vox] join ok uid=%s room=%s peers=%d', socket.data.uid, groupId, peers.length);
        socket.emit('peers', peers);
        socket.to(room).emit('peer-joined', { riderId: socket.data.uid, socketId: socket.id });
        ack(cb, { ok: true });
      });
    });

    socket.on('disconnecting', () => {
      const groupId = socket.data.groupId;
      if (!groupId) return;
      socket.to(VOX_ROOM(groupId)).emit('peer-left', { riderId: socket.data.uid, socketId: socket.id });
      roster.delete(socket.id);
    });
    const removeRosterEntry = () => roster.delete(socket.id);
    socket.on('disconnect', removeRosterEntry);

    // Relay SDP offer/answer / ICE candidate to a specific peer of the SAME group room.
    const relay = (event, field) => (payload) => {
      if (!allow(ctx, socket, 'vox')) return;
      enqueue(async () => {
        const groupId = socket.data.groupId;
        const targetId = payload && payload.targetId;
        if (!groupId || typeof targetId !== 'string' || targetId.length > 64 || targetId === socket.id || !boundedSignal(payload[field])) {
          ctx.stats.invalid_payload += 1;
          return;
        }
        const room = VOX_ROOM(groupId);
        if (!socket.rooms.has(room) || !namespace.adapter.rooms.get(room)?.has(targetId)) {
          ctx.stats.not_in_room += 1;
          // The target id is not in the room (the rider reconnected and got a new
          // id, or already left). An offer/ICE-restart loop to a dead id can never
          // recover, so hand the sender a fresh roster and a peer-gone so it drops
          // the stale peer and rebuilds the mesh.
          socket.emit('peer-gone', { socketId: targetId });
          socket.emit('peers', rosterOf(groupId, socket.id));
          return;
        }
        socket.to(targetId).emit(event, { fromId: socket.id, uid: socket.data.uid, [field]: payload[field] });
      });
    };
    socket.on('sdp', (payload) => {
      if (payload && payload.sdp) console.log('[vox] sdp %s -> %s', payload.sdp.type, String(payload.targetId).slice(0, 6));
      relay('sdp', 'sdp')(payload);
    });
    socket.on('ice', relay('ice', 'candidate'));

    // Dev diagnostics from the client's WebRTC lifecycle (one line each).
    socket.on('vox_debug', (msg) => console.log('[vox][client] %s', String(msg).slice(0, 180)));

    // Broadcast voice_active to the group
    socket.on('voice_active', (active) => {
      if (!allow(ctx, socket, 'vox')) return;      if (typeof active !== 'boolean') {
        ctx.stats.invalid_payload += 1;
        return;
      }
      const groupId = socket.data.groupId;
      if (groupId) {
        console.log('[vox] voice_active uid=%s active=%s', socket.data.uid, active);
        socket.to(VOX_ROOM(groupId)).emit('voice_active', { riderId: socket.id, uid: socket.data.uid, active });
      }
    });
  });
}
