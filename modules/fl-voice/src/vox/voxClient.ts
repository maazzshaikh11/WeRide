/**
 * WebRTC VOX client — Person D.
 * Mesh topology: direct peer connection with each rider in the group (cap 8).
 * Signaling via Socket.io /vox namespace (see server/vox_signaling.js).
 * Audio only. VAD-driven voice_active broadcast.
 *
 * Wire protocol (client <-> server):
 *   C->S  'join'         groupId                             room id string; the server uses the
 *                                                            verified uid (handshake token) as the
 *                                                            riderId — never a body-supplied one.
 *   S->C  'peers'        [{ riderId, socketId }]            existing members
 *   S->C  'peer-joined'  { riderId, socketId }              a member joined
 *   S->C  'peer-left'    { riderId, socketId }              a member left
 *   C->S  'sdp'          { targetId, sdp }                  offer/answer
 *   S->C  'sdp'          { fromId, riderId, sdp }
 *   C->S  'ice'          { targetId, candidate }
 *   S->C  'ice'          { fromId, candidate }
 *   C->S  'voice_active' (active: boolean)
 *   S->C  'voice_active' { riderId, active }
 *
 * Glare avoidance: the joiner creates offers to all existing peers; existing
 * peers only answer. Peers are keyed by socketId (stable for signaling); the
 * app-level riderId is exposed for UI.
 *
 * ICE: STUN by default; TURN servers are injected via params (V4). Credentials
 * are never logged.
 */

import {
  mediaDevices,
  RTCPeerConnection,
  RTCSessionDescription,
  RTCIceCandidate,
  MediaStream,
} from 'react-native-webrtc';

/** ICE server entry (shared with the ambient react-native-webrtc typings). */
export interface RtcIceServerConfig {
  urls: string | string[];
  username?: string;
  credential?: string;
}
import { Vad } from './vad';
import type { AudioFrameSource } from './audioFrameSource';

export const MAX_PEERS = 8; // group cap per spec §2

/** Minimal socket surface (socket.io-client compatible). Keeps this module
 *  unit-testable without the real socket.io-client dependency. */
export interface VoxSocket {
  readonly id?: string;
  on(event: string, listener: (payload: any) => void): void;
  off(event: string, listener?: (payload: any) => void): void;
  emit(event: string, ...args: any[]): void;
}

export interface TurnServerConfig {
  urls: string | string[];
  username?: string;
  credential?: string;
}

/** V4 — ICE/NAT traversal configuration. STUN-only by default; pass TURN
 *  servers for symmetric-NAT traversal. Credentials come from the caller
 *  (e.g. fetched from your backend); they are never logged by this client. */
export interface VoxIceConfig {
  stunUrls?: string[];
  turnServers?: TurnServerConfig[];
  /** 'relay' forces TURN relay (useful for testing restrictive NAT). */
  iceTransportPolicy?: 'all' | 'relay';
}

export type VoxSessionState = 'idle' | 'joining' | 'active' | 'error';

export interface VoxPeerState {
  /** App-level rider id (for UI). */
  riderId: string;
  /** Signaling id (socket.id of the peer). */
  socketId: string;
  connected: boolean;
  hasAudio: boolean;
  speaking: boolean;
}

/** Listener for live session/peer state — implemented by voxStore so the UI
 *  reflects actual client state (no mock state). */
export interface VoxClientListener {
  onSessionState?(state: VoxSessionState): void;
  onPeersChanged?(peers: VoxPeerState[]): void;
  onPeerSpeaking?(riderId: string, speaking: boolean): void;
  /** Local mic activity, detected from the outbound track's audio level. */
  onLocalSpeaking?(speaking: boolean): void;
}

export interface VoxClientParams {
  groupId: string;
  riderId: string;
  socket: VoxSocket;
  ice?: VoxIceConfig;
  /** Re-fetch short-lived relay credentials without interrupting the ride. */
  refreshIce?: () => Promise<VoxIceConfig | undefined>;
  maxPeers?: number;
  listener?: VoxClientListener;
  /** When true, local mic frames fed via feedAudioFrame() drive voice_active. */
  vad?: Vad;
  /**
   * Platform mic-frame source (see audioFrameSource.ts). When provided along
   * with `vad`, captured frames drive voice_active automatically (VOX auto
   * mode). Without it, use setVoiceActive() (PTT manual mode).
   */
  audioSource?: AudioFrameSource;
}

interface PeerEntry {
  riderId: string;
  socketId: string;
  pc: RTCPeerConnection;
  connected: boolean;
  hasAudio: boolean;
  speaking: boolean;
  /** True when this side made the offer (the joiner does; the members answer). */
  offered: boolean;
  /** When this side last saw the connection state change. */
  stateSince: number;
  /** When media (audio) last arrived from this peer. */
  lastMediaAt: number;
  /** When the last recovery attempt was made (a restart storm is worse than one drop). */
  lastRecoveryAt: number;
}

export const DEFAULT_STUN_URLS = ['stun:stun.l.google.com:19302'];

/** How often the peer watchdog looks at the connections. */
export const PEER_WATCH_INTERVAL_MS = 5000;
/** A disconnected peer is rescued after this long. */
export const DISCONNECTED_RECOVERY_MS = 15000;
/** A connected peer that delivers no audio for this long is rescued. */
export const SILENT_PEER_MS = 20000;
/** At most one recovery attempt per peer in this window. */
export const RECOVERY_COOLDOWN_MS = 10000;

/** Build the RTCIceServer list. Exported for tests and for callers that need
 *  to inspect the effective config. TURN credentials are passed through
 *  opaquely — never logged or persisted here. */
export function buildIceServers(ice?: VoxIceConfig): RtcIceServerConfig[] {
  const servers: RtcIceServerConfig[] = [
    { urls: ice?.stunUrls?.length ? ice.stunUrls : DEFAULT_STUN_URLS },
  ];
  for (const t of ice?.turnServers ?? []) {
    servers.push({ urls: t.urls, username: t.username, credential: t.credential });
  }
  return servers;
}

export class VoxClient {
  readonly groupId: string;
  readonly riderId: string;
  readonly socket: VoxSocket;
  readonly maxPeers: number;

  private _ice: VoxIceConfig;
  private readonly _refreshIceProvider?: () => Promise<VoxIceConfig | undefined>;
  private _iceRefresh?: Promise<void>;
  private _iceRefreshTimer?: ReturnType<typeof setInterval>;
  private _pendingIce = new Map<string, Array<{ candidate: string; sdpMid?: string | null; sdpMLineIndex?: number | null }>>();
  private readonly _listener?: VoxClientListener;
  private readonly _vad?: Vad;
  private readonly _audioSource?: AudioFrameSource;

  private _peers = new Map<string, PeerEntry>(); // key: peer socketId
  private _localStream?: MediaStream;
  private _voiceActive = false;
  private _muted = true; // push-to-talk: the mic stays closed until the talk button is held
  private _sessionState: VoxSessionState = 'idle';
  private _started = false;
  private _signalingDisconnected = false;
  private _rejoinTimer?: ReturnType<typeof setTimeout>;
  private _rejoining = false;
  private _statsTimer?: ReturnType<typeof setInterval>;
  private _pollingSpeaking = false;
  /** The peer watchdog (failed or persistently disconnected connections). */
  private _watchTimer?: ReturnType<typeof setInterval>;

  /** Dev diagnostics: report this client's WebRTC lifecycle to the server log. */
  private _dbg(msg: string): void {
    try { this.socket.emit('vox_debug', `${this.riderId} ${msg}`); } catch { /* not connected */ }
  }

  constructor(params: VoxClientParams) {
    this.groupId = params.groupId;
    this.riderId = params.riderId;
    this.socket = params.socket;
    this.maxPeers = params.maxPeers ?? MAX_PEERS;
    this._ice = params.ice ?? {};
    this._refreshIceProvider = params.refreshIce;
    this._listener = params.listener;
    this._vad = params.vad;
    this._audioSource = params.audioSource;
  }

  get sessionState(): VoxSessionState {
    return this._sessionState;
  }

  get isVoiceActive(): boolean {
    return this._voiceActive;
  }

  get isMuted(): boolean {
    return this._muted;
  }

  /** Push-to-talk gate: disables the outgoing audio track so the crew hears
   *  nothing until the talk button is held. */
  setMuted(muted: boolean): void {
    this._muted = muted;
    this._localStream?.getTracks().forEach((t) => {
      (t as { enabled: boolean }).enabled = !muted;
    });
    if (muted && this._voiceActive) this.setVoiceActive(false);
  }

  /** Live peer state for UI. Returns a fresh array each call. */
  getPeers(): VoxPeerState[] {
    return [...this._peers.values()].map((p) => ({
      riderId: p.riderId,
      socketId: p.socketId,
      connected: p.connected,
      hasAudio: p.hasAudio,
      speaking: p.speaking,
    }));
  }

  get iceConfig(): VoxIceConfig {
    return this._ice;
  }

  async start(): Promise<void> {
    if (this._started) return;
    this._started = true;
    this._setSessionState('joining');

    try {
      this._localStream = await mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        video: false,
      });
    } catch (err) {
      this._started = false;
      this._setSessionState('error');
      throw err;
    }

    this.socket.on('peers', this._onPeers);
    this.socket.on('peer-joined', this._onPeerJoined);
    this.socket.on('peer-left', this._onPeerLeft);
    this.socket.on('peer-gone', this._onPeerGone);
    this.socket.on('sdp', this._onRemoteSdp);
    this.socket.on('ice', this._onRemoteIce);
    this.socket.on('voice_active', this._onVoiceActive);
    this._dbg(`start: mic=${this._localStream ? this._localStream.getAudioTracks().length : -1} tracks, watching peers`);
    this.socket.on('reconnect', this._onReconnect);
    this.socket.on('disconnect', this._onDisconnect);
    this.socket.on('connect', this._onConnect);
    if (this._refreshIceProvider) {
      this._iceRefreshTimer = setInterval(() => { void this._refreshIce(); }, 60_000);
    }

    // Push-to-talk mode: the mic is closed until setMuted(false).
    if (!this._audioSource) {
      // Call-like channel: open mic from the moment we join; speaking is
      // detected from the track's audio level and broadcast automatically.
      this.setMuted(false);
      this._startTalkDetection();
    }

    if (!(await this._joinRoom())) {
      await this.stop();
      this._setSessionState('error');
      throw new Error('voice channel join was refused');
    }

    // VOX auto mode: platform mic frames -> VAD -> voice_active.
    if (this._audioSource && this._vad) {
      await this._audioSource.start((samples) => {
        this.feedAudioFrame(samples);
      });
    }

    this._setSessionState('active');
  }

  /** Feed a local mic audio frame through VAD; broadcasts voice_active on
   *  transitions. Frame capture itself is platform-specific; the detection
   *  pipeline (Vad) is real. No-op when no Vad was provided. */
  feedAudioFrame(samples: Float32Array): boolean {
    if (!this._vad || !this._started) return this._voiceActive;
    const speaking = this._vad.processFrame(samples);
    this.setVoiceActive(speaking);
    return speaking;
  }

  /** Broadcast voice_active to the group (VAD-detected or PTT-driven). */
  setVoiceActive(active: boolean): void {
    if (this._voiceActive === active) return;
    this._voiceActive = active;
    this._listener?.onLocalSpeaking?.(active);
    this.socket.emit('voice_active', active);
    this._emitPeers();
  }

  /** Room-level speaking detection: WebRTC reports the outbound track's audio
   *  level (0..1 RMS) in getStats — no mic frames needed. Speech sits well
   *  above room noise, and a lower drop-out threshold keeps the flag from
   *  flickering between words. */
  private _startTalkDetection(): void {
    if (this._statsTimer) return;
    this._statsTimer = setInterval(() => { void this._pollSpeaking(); }, 300);
    if (!this._watchTimer) {
      this._watchTimer = setInterval(() => { this._watchPeers(); }, PEER_WATCH_INTERVAL_MS);
    }
  }

  private async _pollSpeaking(): Promise<void> {
    if (!this._started || this._pollingSpeaking) return;
    if (this._muted) { this.setVoiceActive(false); return; }
    this._pollingSpeaking = true;
    try {
      let level = 0;
      for (const entry of this._peers.values()) {
        if (!this._started || this._muted) return;
        try {
          (await (entry.pc as any).getStats())?.forEach?.((s: Record<string, unknown>) => {
            const inbound = s.type === 'inbound-rtp' || s.type === 'remote-inbound-rtp' || s.type === 'track' || s.isRemote === true;
            const a = s.audioLevel;
            if (!inbound && typeof a === 'number' && Number.isFinite(a) && a > level) level = a;
          });
        } catch { /* peer closed mid-poll */ }
      }
      if (!this._started || this._muted) return;
      const active = this._voiceActive ? level > 0.03 : level > 0.05;
      this.setVoiceActive(active);
    } finally {
      this._pollingSpeaking = false;
    }
  }

  /**
   * Rejoin after the signaling socket reconnects: closes stale peer
   * connections, clears peer state, and re-emits join. The server replies
   * with `peers`, which rebuilds the mesh via fresh offers. The mic stream
   * is kept — no re-acquisition. Safe to call manually if the socket never
   * emits 'reconnect' (the client also listens for it automatically).
   */
  async reconnect(): Promise<void> {
    if (!this._started || this._rejoining) return;
    this._rejoining = true;
    if (this._rejoinTimer) clearTimeout(this._rejoinTimer);
    this._rejoinTimer = undefined;
    this._setSessionState('joining');
    const stalePeers = [...this._peers.values()];
    this._peers.clear();
    for (const entry of stalePeers) {
      try {
        entry.pc.close();
      } catch {
        /* already closed */
      }
    }
    this._pendingIce.clear();
    this._voiceActive = false;
    this._emitPeers();
    await this._refreshIce();
    if (!this._started || this._signalingDisconnected) { this._rejoining = false; return; }
    const joined = await this._joinRoom();
    this._rejoining = false;
    if (!this._started) return;
    if (joined && !this._signalingDisconnected) {
      this._setSessionState('active');
    } else {
      this._setSessionState('joining');
      if (!this._signalingDisconnected) this._rejoinTimer = setTimeout(() => void this.reconnect(), 3000);
    }
  }

  async stop(): Promise<void> {
    this._started = false;
    if (this._iceRefreshTimer) clearInterval(this._iceRefreshTimer);
    this._iceRefreshTimer = undefined;
    if (this._rejoinTimer) clearTimeout(this._rejoinTimer);
    this._rejoinTimer = undefined;
    this._signalingDisconnected = false;
    if (this._watchTimer) {
      clearInterval(this._watchTimer);
      this._watchTimer = undefined;
    }
    if (this._statsTimer) {
      clearInterval(this._statsTimer);
      this._statsTimer = undefined;
    }
    this.socket.off('peers', this._onPeers);
    this.socket.off('peer-joined', this._onPeerJoined);
    this.socket.off('peer-left', this._onPeerLeft);
    this.socket.off('peer-gone', this._onPeerGone);
    this.socket.off('sdp', this._onRemoteSdp);
    this.socket.off('ice', this._onRemoteIce);
    this.socket.off('voice_active', this._onVoiceActive);
    this.socket.off('reconnect', this._onReconnect);
    this.socket.off('disconnect', this._onDisconnect);
    this.socket.off('connect', this._onConnect);
    try {
      await this._audioSource?.stop();
    } catch {
      /* capture already stopped */
    }
    for (const entry of this._peers.values()) {
      try {
        entry.pc.close();
      } catch {
        /* already closed */
      }
    }
    this._peers.clear();
    this._pendingIce.clear();
    try {
      this._localStream?.getTracks().forEach((t) => t.stop());
      this._localStream?.release();
    } catch {
      /* already released */
    }
    this._localStream = undefined;
    this._voiceActive = false;
    this._started = false;
    this._setSessionState('idle');
    this._emitPeers();
  }

  // ------------------------------------------------------------------ peers

  private _createPeer(socketId: string, riderId: string): RTCPeerConnection {
    const existing = this._peers.get(socketId);
    if (existing) return existing.pc;
    if (this._peers.size >= this.maxPeers) {
      throw new Error(`Group full for voice (max ${this.maxPeers})`);
    }
    const pc = new RTCPeerConnection({
      iceServers: buildIceServers(this._ice),
      ...(this._ice.iceTransportPolicy ? { iceTransportPolicy: this._ice.iceTransportPolicy } : {}),
    });
    const now = Date.now();
    const entry: PeerEntry = {
      riderId, socketId, pc, connected: false, hasAudio: false, speaking: false,
      offered: false, stateSince: now, lastMediaAt: 0, lastRecoveryAt: 0,
    };
    // react-native-webrtc's typings differ from RN-package typings; casts keep this
    // module compiling against both (run-time API surface is the same).
    const anyPc = pc as any;
    anyPc.onicecandidate = (event: { candidate: RTCIceCandidate | null }) => {
      if (this._peers.get(socketId) !== entry) return;
      if (event.candidate) {
        this.socket.emit('ice', { targetId: socketId, candidate: event.candidate.toJSON() });
      }
    };
    anyPc.ontrack = (event: { streams: { length: number }[] }) => {
      if (this._peers.get(socketId) !== entry) return;
      entry.hasAudio = event.streams.length > 0;
      entry.lastMediaAt = Date.now();
      this._emitPeers();
    };
    (pc as any).onconnectionstatechange = () => {
      if (this._peers.get(socketId) !== entry) return;
      entry.connected = pc.connectionState === 'connected';
      entry.stateSince = Date.now();
      this._dbg(`peer ${socketId.slice(0, 6)} connectionState=${pc.connectionState}`);
      // A failed connection is dead for good on this network path (the phone
      // changed network, a NAT vanished). A fresh ICE round usually rescues it.
      if (pc.connectionState === 'failed') this._recoverPeer(socketId);
      this._emitPeers();
    };
    this._localStream?.getTracks().forEach((t) => {
      if (this._localStream) pc.addTrack(t, this._localStream);
    });
    this._peers.set(socketId, entry);
    this._emitPeers();
    return pc;
  }

  /**
   * Rescue a dead peer connection: a new ICE round (restartIce) and, when this
   * side is the offerer, a fresh offer. Unilateral on purpose — the far side's
   * peer connection is still alive, so a new offer/answer round is enough.
   */
  private _recoverPeer(socketId: string): void {
    const entry = this._peers.get(socketId);
    if (!entry) return;
    const now = Date.now();
    if (now - entry.lastRecoveryAt < RECOVERY_COOLDOWN_MS) return; // one attempt per window
    entry.lastRecoveryAt = now;
    const pc = entry.pc as any;
    try {
      pc.restartIce?.();
    } catch {
      /* not supported on this platform — the watchdog still rebuilds below */
    }
    this._dbg(`peer ${socketId.slice(0, 6)} recovery: ICE restart`);
    if (entry.offered) {
      void this._makeOffer(socketId).catch((err) => {
        this._dbg(`peer ${socketId.slice(0, 6)} recovery offer failed: ${err instanceof Error ? err.message : String(err)}`);
      });
    } else {
      // Only the offerer can renegotiate this connection. Rejoining asks the
      // room for a fresh roster so this side can initiate a new connection.
      void this.reconnect();
    }
  }

  /**
   * Recover failed or persistently disconnected connections. A track event
   * does not indicate ongoing audio traffic, so it must not be used as a
   * silence timer: muted or quiet riders can remain connected indefinitely.
   */
  private _watchPeers(): void {
    if (!this._started) return;
    const now = Date.now();
    for (const [socketId, entry] of this._peers) {
      const state = entry.pc.connectionState;
      if (state === 'failed') {
        this._recoverPeer(socketId);
      } else if (state === 'disconnected' && now - entry.stateSince > DISCONNECTED_RECOVERY_MS) {
        this._recoverPeer(socketId);
      }
    }
  }

  private _closePeer(socketId: string): void {
    this._pendingIce.delete(socketId);
    const entry = this._peers.get(socketId);
    if (!entry) return;
    this._peers.delete(socketId);
    try {
      entry.pc.close();
    } catch {
      /* already closed */
    }
    this._emitPeers();
  }

  /** Ask the server to put us in the group room and wait for its answer, so a
   *  refused join shows as a failure instead of a silent 'live' channel. */
  private _joinRoom(timeoutMs = 5000): Promise<boolean> {
    return new Promise((resolve) => {
      let settled = false;
      const finish = (ok: boolean) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(ok);
      };
      const timer = setTimeout(() => finish(false), timeoutMs);
      try {
        this.socket.emit('join', this.groupId, (res?: { ok?: boolean }) => finish(res?.ok === true));
      } catch {
        finish(false);
      }
    });
  }

  private async _makeOffer(socketId: string): Promise<void> {
    const entry = this._peers.get(socketId);
    if (!entry) return;
    entry.offered = true;
    const pc = entry.pc as any;
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    // react-native-webrtc's offer is a plain { type, sdp } — it has no toJSON().
    this.socket.emit('sdp', { targetId: socketId, sdp: { type: offer.type, sdp: offer.sdp } });
  }

  // --------------------------------------------------------------- signaling

  /** Existing members: joiner initiates offers (glare-free). */
  private _onPeers = (peers: Array<{ riderId: string; socketId: string }>): void => {
    if (!Array.isArray(peers)) return;
    this._dbg(`peers roster: ${peers.length}`);
    // Ids the room does not list are dead (kept across a reconnect): drop them.
    const present = new Set(peers.map((p) => p?.socketId).filter(Boolean));
    for (const socketId of [...this._peers.keys()]) {
      if (socketId !== this.socket.id && !present.has(socketId)) this._closePeer(socketId);
    }
    for (const p of peers) {
      if (!p || p.socketId === this.socket.id) continue;
      try {
        this._createPeer(p.socketId, p.riderId ?? p.socketId);
        void this._makeOffer(p.socketId).catch((err) => {
          this._dbg(`offer to ${p.socketId.slice(0, 6)} failed: ${err instanceof Error ? err.message : String(err)}`);
          this._setSessionState('error');
        });
      } catch (err) {
        this._dbg(`peer create failed: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  };

  /** A member joined after us: create the PC and wait for their offer. */
  private _onPeerJoined = (payload: { riderId: string; socketId: string }): void => {
    if (!payload || payload.socketId === this.socket.id) return;
    try {
      this._createPeer(payload.socketId, payload.riderId ?? payload.socketId);
    } catch {
      // group full — skip
    }
  };

  private _onPeerLeft = (payload: { riderId: string; socketId: string }): void => {
    if (!payload) return;
    this._closePeer(payload.socketId);
  };

  /** The server could not deliver to a socket id that left the room (our peer's
   *  app closed and it reconnected under a new id): drop the stale peer now,
   *  otherwise the recovery watchdog offers to a dead id forever. */
  private _onPeerGone = (payload: { socketId?: string }): void => {
    if (!payload?.socketId) return;
    this._dbg(`peer ${payload.socketId.slice(0, 6)} gone (stale socket id)`);
    this._closePeer(payload.socketId);
  };

  private _onReconnect = (): void => {
    void this.reconnect().catch(() => this._setSessionState('error'));
  };

  private _onDisconnect = (): void => {
    if (!this._started) return;
    this._signalingDisconnected = true;
    if (this._rejoinTimer) clearTimeout(this._rejoinTimer);
    this._rejoinTimer = undefined;
    this._setSessionState('joining');
  };

  private _onConnect = (): void => {
    if (!this._started || !this._signalingDisconnected) return;
    this._signalingDisconnected = false;
    void this.reconnect().catch(() => this._setSessionState('error'));
  };

  private _onRemoteSdp = async (payload: { fromId: string; uid?: string; riderId?: string; sdp: { type: string; sdp?: string } }): Promise<void> => {
    if (!payload || !payload.sdp) return;
    try {
      let entry = this._peers.get(payload.fromId);
      if (!entry) {
        try {
          this._createPeer(payload.fromId, payload.uid ?? payload.riderId ?? payload.fromId);
        } catch {
          return; // group full
        }
        entry = this._peers.get(payload.fromId)!;
      }
      const remote = new RTCSessionDescription({
        type: payload.sdp.type as RTCSessionDescription['type'],
        sdp: payload.sdp.sdp ?? '',
      });
      const offerPc = entry.pc as any;
      await offerPc.setRemoteDescription(remote);
      if (this._peers.get(payload.fromId) !== entry) return;
      const queued = this._pendingIce.get(payload.fromId) ?? [];
      this._pendingIce.delete(payload.fromId);
      for (const candidate of queued) {
        try { await offerPc.addIceCandidate(new RTCIceCandidate(candidate)); } catch { /* stale candidate */ }
      }
      if (payload.sdp.type === 'offer') {
        const answer = await offerPc.createAnswer();
        await offerPc.setLocalDescription(answer);
        this.socket.emit('sdp', { targetId: payload.fromId, sdp: { type: answer.type, sdp: answer.sdp } });
      }
      this._emitPeers();
    } catch (err) {
      this._dbg(`remote sdp (${payload.sdp.type}) failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  private _onRemoteIce = async (payload: { fromId: string; candidate: { candidate: string; sdpMid?: string | null; sdpMLineIndex?: number | null } }): Promise<void> => {
    if (!payload?.fromId || !payload.candidate || typeof payload.candidate.candidate !== 'string') return;
    const entry = this._peers.get(payload.fromId);
    if (!entry || !(entry.pc as any).remoteDescription) {
      if (!this._pendingIce.has(payload.fromId) && this._pendingIce.size >= this.maxPeers) return;
      const pending = this._pendingIce.get(payload.fromId) ?? [];
      if (pending.length < 64) pending.push(payload.candidate);
      this._pendingIce.set(payload.fromId, pending);
      return;
    }
    try {
      await (entry.pc as any).addIceCandidate(new RTCIceCandidate(payload.candidate));
    } catch {
      // stale candidate after close — safe to ignore
    }
  };

  /** Refresh expired TURN credentials for future peer connections and ICE restarts. */
  private _refreshIce(): Promise<void> {
    if (!this._refreshIceProvider) return Promise.resolve();
    if (this._iceRefresh) return this._iceRefresh;
    const task = (async () => {
      try {
        const fresh = await this._refreshIceProvider!();
        if (!this._started || !fresh || fresh === this._ice) return;
        const previous = JSON.stringify(this._ice);
        this._ice = fresh;
        if (JSON.stringify(fresh) === previous) return;
        for (const [id, entry] of this._peers) {
          try {
            (entry.pc as any).setConfiguration({ iceServers: buildIceServers(fresh), ...(fresh.iceTransportPolicy ? { iceTransportPolicy: fresh.iceTransportPolicy } : {}) });
            if (entry.offered) this._recoverPeer(id);
          } catch { /* recovery on a later network change can rebuild this peer */ }
        }
      } catch { /* retain the last known relay and retry on the next tick */ }
    })();
    this._iceRefresh = task;
    void task.finally(() => { if (this._iceRefresh === task) this._iceRefresh = undefined; });
    return task;
  }

  private _onVoiceActive = (payload: { riderId: string; active: boolean }): void => {
    if (!payload || typeof payload.riderId !== 'string') return;
    let changed = false;
    for (const entry of this._peers.values()) {
      // The hardened server sends riderId = the sender's socket id (verified uid
      // rides along as `uid`); peers joined later via roster carry the uid. Match both ways.
      if ((entry.socketId === payload.riderId || entry.riderId === payload.riderId) && entry.speaking !== payload.active) {
        entry.speaking = payload.active;
        changed = true;
      }
    }
    if (changed) {
      this._listener?.onPeerSpeaking?.(payload.riderId, payload.active);
      this._emitPeers();
    }
  };

  // ------------------------------------------------------------------ notify

  private _setSessionState(state: VoxSessionState): void {
    this._sessionState = state;
    try {
      this._listener?.onSessionState?.(state);
    } catch {
      /* listener must never break the client */
    }
  }

  private _emitPeers(): void {
    try {
      this._listener?.onPeersChanged?.(this.getPeers());
    } catch {
      /* listener must never break the client */
    }
  }
}
