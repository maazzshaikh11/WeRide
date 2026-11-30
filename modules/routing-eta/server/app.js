// Server factory: Express REST + Socket.io (live location fan-out, signals, VOX).
//
// Every connection and request is authenticated with the rider's Firebase ID
// token; see docs/security/server.md for the threat model.

import express from 'express';
import http from 'http';
import { Server } from 'socket.io';

import { handleRoute } from './astar.js';
import { snapToRoad } from './providers/ola_snap_provider.js';
import { getGeocoder } from './providers/index.js';
import { buildStaticMapUrl, buildTileUrl } from './staticmap.js';
import { handleFlSubmit, handleFlGlobal } from './fl_proxy.js';
import { voxTurnHandler } from './vox_turn.js';
import { setupVoxSignaling } from './vox_signaling.js';
import { loadSecurityConfig } from './security/config.js';
import { KeyedLimiter } from './security/token_bucket.js';
import {
  securityHeaders,
  corsMiddleware,
  socketCorsOption,
  requireAuth,
  rateLimitByUid,
  requireGroupMembership,
  errorHandler,
  createAuthFailLimiter,
} from './security/http.js';
import { sanitizeLocationPayload, sanitizeSignalPayload, parseGroupId, SIGNAL_LABELS } from './security/validation.js';
import {
  GROUP_ROOM,
  MAX_GROUPS_PER_SOCKET,
  createSecurityContext,
  socketAuthMiddleware,
  onSocketConnected,
  allow,
  memberOf,
  ack,
} from './security/sockets.js';

export { SIGNAL_LABELS };

/**
 * @param {ReturnType<typeof loadSecurityConfig>} [config]
 * @returns {{app, server, io, ctx}}
 */
export function createRealtimeServer(config = loadSecurityConfig()) {
  const authFail = createAuthFailLimiter(config.limits);
  const ctx = createSecurityContext(config, authFail);

  // ---------------------------------------------------------------- REST
  const app = express();
  app.disable('x-powered-by');
  if (config.trustProxy) app.set('trust proxy', true);
  app.use(securityHeaders);
  app.use(corsMiddleware(config.allowedOrigins));

  const auth = requireAuth({ authFail, trustProxy: config.trustProxy });
  const routeLimit = rateLimitByUid(new KeyedLimiter(config.limits.route));
  // B2: snap has its own bucket (400/hour per rider) so a free-riding rider never
  // eats the route quota and a hot client is stopped with a 429 + Retry-After.
  const staticMapLimit = rateLimitByUid(new KeyedLimiter(config.limits.staticMap));
  const satelliteLimit = rateLimitByUid(new KeyedLimiter(config.limits.satellite));
  const snapLimit = rateLimitByUid(new KeyedLimiter(config.limits.snap));
  const flSubmitLimit = rateLimitByUid(new KeyedLimiter(config.limits.flSubmit));
  const flGlobalLimit = rateLimitByUid(new KeyedLimiter(config.limits.flGlobal));
  const turnLimit = rateLimitByUid(new KeyedLimiter(config.limits.turn));
  // Authentication runs BEFORE the body is parsed: anonymous callers cannot make us read/parse bodies.
  const json = express.json({ limit: config.bodyLimit });
  const flJson = express.json({ limit: config.flBodyLimit });

  // Routing/ETA API (Person C)
  app.post('/route', auth, routeLimit, json, requireGroupMembership(), handleRoute);

  // F3: forward place search through the server geocoder (Ola when configured).
  // The provider key never leaves the server, and the app gets a stable shape:
  // { results: [{ label, lat, lng }] }. The Google/OSM clients stay in the repo but
  // are no longer the map's search source.
  app.get('/geo/search', auth, routeLimit, async (req, res) => {
    const q = String(req.query?.q ?? '').trim();
    if (q.length < 3 || q.length > 200) {
      res.status(400).json({ error: 'q must be 3..200 characters' });
      return;
    }
    const pLat = Number(req.query?.lat);
    const pLng = Number(req.query?.lng);
    const proximity = Number.isFinite(pLat) && Number.isFinite(pLng)
      && Math.abs(pLat) <= 90 && Math.abs(pLng) <= 180
      ? { lat: pLat, lng: pLng }
      : undefined;
    try {
      const geocoder = getGeocoder();
      if (!geocoder.available()) {
        res.status(503).json({ error: 'geocoder unavailable' });
        return;
      }
      const startedAt = Date.now();
      const results = await geocoder.forward(q, { proximity, limit: 5 });
      // One line per search so a "no results" report can be answered with evidence:
      // did the request arrive, which provider, and how many rows came back.
      console.log(
        `[geo] search q="${q}" provider=${geocoder.name} results=${Array.isArray(results) ? results.length : 0} ${Date.now() - startedAt}ms`,
      );
      res.json({ provider: geocoder.name, results });
    } catch (e) {
      res.status(502).json({ error: 'geocoder failed' });
    }
  });

  // F3: reverse geocode through the same server-side provider (labels on the map).
  app.get('/geo/reverse', auth, routeLimit, async (req, res) => {
    const lat = Number(req.query?.lat);
    const lng = Number(req.query?.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
      res.status(400).json({ error: 'lat and lng are required' });
      return;
    }
    try {
      const geocoder = getGeocoder();
      if (!geocoder.available()) {
        res.status(503).json({ error: 'geocoder unavailable' });
        return;
      }
      const label = await geocoder.reverse(lat, lng);
      res.json({ provider: geocoder.name, label });
    } catch (e) {
      res.status(502).json({ error: 'geocoder failed' });
    }
  });

  // Ride thumbnails: Ola Static Maps through our proxy. The API key stays on the
  // server; the app sends the route polyline and gets a PNG back.
  app.get('/staticmap', auth, staticMapLimit, async (req, res) => {
    const built = buildStaticMapUrl(req.query ?? {}, process.env.OLA_MAPS_API_KEY, process.env.OLA_MAPS_BASE_URL);
    if ('error' in built) {
      res.status(400).json({ error: built.error });
      return;
    }
    try {
      const upstream = await fetch(built.url, { signal: AbortSignal.timeout(6000) });
      if (!upstream.ok) {
        res.status(502).json({ error: `static map HTTP ${upstream.status}` });
        return;
      }
      const buf = Buffer.from(await upstream.arrayBuffer());
      res.setHeader('Content-Type', 'image/png');
      // The image depends only on the URL (route + size + style): cache it.
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.send(buf);
    } catch (e) {
      res.status(502).json({ error: 'static map unavailable' });
    }
  });

  // Satellite thumbnail tiles. Ola's "satellite" style is broken for Static Maps (HTTP 500,
  // its style.json points at /tmp/mosaic.json), but the raster mosaic tiles below it work and
  // are the only satellite imagery Ola serves (native up to z14). The app places the tiles for
  // a ride's bounds itself, so each tile is cached once and reused across cards.
  app.get('/satellite/:z/:x/:y', auth, satelliteLimit, async (req, res) => {
    const url = buildTileUrl(
      Number(req.params.z),
      Number(req.params.x),
      Number(req.params.y),
      process.env.OLA_MAPS_API_KEY,
      process.env.OLA_MAPS_BASE_URL,
    );
    if (!url) {
      res.status(400).json({ error: 'tile out of range' });
      return;
    }
    try {
      const upstream = await fetch(url, { signal: AbortSignal.timeout(8000) });
      if (!upstream.ok) {
        res.status(502).json({ error: `satellite HTTP ${upstream.status}` });
        return;
      }
      const buf = Buffer.from(await upstream.arrayBuffer());
      res.setHeader('Content-Type', 'image/png');
      // Tiles are immutable imagery: cache hard on the device.
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.send(buf);
    } catch {
      res.status(502).json({ error: 'satellite unavailable' });
    }
  });

  // B2: Ola SnapToRoad proxy. The provider key stays server-side; the client only
  // ever sends points. Null (unconfigured/rejected) is an honest 503, never a
  // fabricated snapped position.
  app.post('/snap', auth, snapLimit, json, async (req, res) => {
    const points = Array.isArray(req.body?.points) ? req.body.points : null;
    if (!points || points.length === 0 || points.length > 500) {
      res.status(400).json({ error: 'points must be 1..500 [{lat,lng}]' });
      return;
    }
    const bad = points.some(
      (p) => !p || typeof p !== 'object'
        || !Number.isFinite(p.lat) || !Number.isFinite(p.lng)
        || Math.abs(p.lat) > 90 || Math.abs(p.lng) > 180,
    );
    if (bad) {
      res.status(400).json({ error: 'every point needs a finite lat|lng' });
      return;
    }
    try {
      const snapped = await snapToRoad(points, { requestId: req.uid ? `u-${req.uid}` : undefined });
      if (!snapped) {
        res.status(503).json({ error: 'snap unavailable' });
        return;
      }
      res.json({ points: snapped });
    } catch {
      // Express 4 does not catch async rejections: an unhandled one would leave
      // the request hanging until the client gives up.
      res.status(503).json({ error: 'snap unavailable' });
    }
  });

  // FL aggregation proxy (Person D). The submitting identity is the verified uid, never the body's claim.
  app.post(
    '/fl/submit',
    auth,
    flSubmitLimit,
    flJson,
    (req, res, next) => {
      if (req.body && typeof req.body === 'object') req.body.client_id = req.uid;
      next();
    },
    handleFlSubmit
  );
  app.get('/fl/global', auth, flGlobalLimit, handleFlGlobal);

  // TURN credentials (Person D): minted server-side so the shared secret never ships in the APK.
  app.get('/vox/turn', auth, turnLimit, voxTurnHandler);

  app.use((req, res) => res.status(404).json({ error: 'not found' }));
  app.use(errorHandler);

  const server = http.createServer(app);

  // ---------------------------------------------------------------- sockets
  const io = new Server(server, {
    cors: socketCorsOption(config.allowedOrigins),
    maxHttpBufferSize: 64 * 1024, // location/signal/sdp payloads are tiny; default is 1 MB
  });

  setupVoxSignaling(io.of('/vox'), ctx);

  // Live location fan-out (Person A).
  // A socket joins a per-group room ONLY if its verified uid is in the group's
  // member_ids. location:update / signal:send are forwarded only to a room this
  // socket is in, and only with rider_id == the verified uid. The sender does
  // not receive its own echo (socket.to excludes the sender).
  io.use(socketAuthMiddleware(ctx));

  io.on('connection', (socket) => {
    const enqueue = onSocketConnected(ctx, socket);
    const uid = socket.data.uid;

    socket.on('join-group', (msg, cb) => {
      if (!allow(ctx, socket, 'join')) return ack(cb, { ok: false, error: 'rate_limited' });
      const groupId = parseGroupId(msg);
      if (!groupId) {
        ctx.stats.invalid_payload += 1;
        return ack(cb, { ok: false, error: 'invalid' });
      }
      enqueue(async () => {
        const room = GROUP_ROOM(groupId);
        if (!socket.rooms.has(room)) {
          const joined = [...socket.rooms].filter((r) => r.startsWith('group:')).length;
          if (joined >= MAX_GROUPS_PER_SOCKET) return ack(cb, { ok: false, error: 'too_many_groups' });
        }
        if (!(await memberOf(groupId, uid))) {
          ctx.stats.join_denied += 1;
          console.warn('[auth] join-group denied: not a group member');
          return ack(cb, { ok: false, error: 'forbidden' });
        }
        socket.join(room);
        ack(cb, { ok: true });
      });
    });

    socket.on('leave-group', (msg) => {
      const groupId = parseGroupId(msg);
      if (groupId) socket.leave(GROUP_ROOM(groupId));
    });

    // Shared gate for room-scoped events. Resolves to the room name or null (and counts why).
    const authorise = async (payload, riderId, groupId) => {
      if (payload.rider_id !== uid) {
        ctx.stats.spoof_rejected += 1;
        console.warn(`[auth] ${riderId} rejected: rider_id does not match the authenticated user`);
        return null;
      }
      const room = GROUP_ROOM(groupId);
      if (!socket.rooms.has(room)) {
        ctx.stats.not_in_room += 1;
        return null;
      }
      // Cached lookup: a member removed from the group loses the room within the cache TTL.
      if (!(await memberOf(groupId, uid))) {
        ctx.stats.membership_revoked += 1;
        socket.leave(room);
        return null;
      }
      return room;
    };

    // Relay a quick signal to the rest of the sender's group as `signal:received`.
    socket.on('signal:send', (payload) => {
      if (!allow(ctx, socket, 'signal')) return;
      enqueue(async () => {
        const clean = sanitizeSignalPayload(payload);
        if (!clean) {
          ctx.stats.invalid_payload += 1;
          return;
        }
        const room = await authorise(clean, 'signal:send', clean.group_id);
        if (!room) return;
        socket.to(room).emit('signal:received', {
          group_id: clean.group_id,
          rider_id: uid, // server-attested
          label: clean.label,
          sent_at: Date.now(),
        });
      });
    });

    socket.on('location:update', (payload) => {
      if (!allow(ctx, socket, 'location')) return;
      enqueue(async () => {
        const clean = sanitizeLocationPayload(payload);
        if (!clean) {
          // Malformed payloads are dropped, never forwarded.
          ctx.stats.invalid_payload += 1;
          return;
        }
        const room = await authorise(clean, 'location:update', clean.group_id);
        if (!room) return;
        socket.to(room).emit('location:update', clean);
      });
    });
  });

  return { app, server, io, ctx };
}
