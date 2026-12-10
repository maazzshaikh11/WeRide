/**
 * VoxClient tests — Person D, V3 (real peer-connection management) + V4 (TURN).
 * Uses the fleshed-out webrtcMock + socketMock (no real network).
 */
import {
  VoxClient,
  MAX_PEERS,
  DEFAULT_STUN_URLS,
  buildIceServers,
  VoxClientListener,
  VoxPeerState,
  VoxSessionState,
} from '../src/vox/voxClient';
import { Vad } from '../src/vox/vad';
import type { AudioFrameSource } from '../src/vox/audioFrameSource';

interface MockSocketIface {
  id?: string;
  on(event: string, listener: (payload: any) => void): void;
  off(event: string, listener?: (payload: any) => void): void;
  emit(event: string, payload?: unknown): void;
  trigger(event: string, payload?: unknown): void;
  emittedEvents(event: string): any[];
  listenerCount(event: string): number;
  ackResponses: Record<string, any>;
  emitted: Array<{ event: string; payload?: unknown }>;
}
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { MockSocket } = require('./__mocks__/socketMock') as {
  MockSocket: new (id?: string) => MockSocketIface;
};

// NOTE: use require (not jest.requireMock) — the client resolves the mock via
// plain require, and requireMock returns a different module instance here.
// eslint-disable-next-line @typescript-eslint/no-var-requires
const webrtcMock = require('react-native-webrtc');
const MockPC = webrtcMock.__mock.MockRTCPeerConnection;

/** Every client a test starts must be stopped afterwards: the talk-detection
 *  interval keeps Jest from exiting. */
const clients: VoxClient[] = [];
afterEach(async () => {
  jest.useRealTimers();
  await Promise.allSettled(clients.splice(0).map((c) => c.stop()));
  MockPC.reset();
});

/** Advance fake timers, then let the async talk-detection poll settle. */
async function actFlush(ms: number): Promise<void> {
  jest.advanceTimersByTime(ms);
  await flush();
  await flush();
}

function makeClient(opts: {
  listener?: VoxClientListener;
  ice?: any;
  maxPeers?: number;
  vad?: Vad;
  audioSource?: AudioFrameSource;
  socketId?: string;
  refreshIce?: () => Promise<any>;
} = {}) {
  const socket = new MockSocket(opts.socketId ?? 'local-socket');
  const client = new VoxClient({
    groupId: 'g1',
    riderId: 'rider-a',
    socket,
    listener: opts.listener,
    ice: opts.ice,
    refreshIce: opts.refreshIce,
    maxPeers: opts.maxPeers,
    vad: opts.vad,
    audioSource: opts.audioSource,
  });
  clients.push(client);
  return { client, socket };
}

const flush = () => new Promise<void>((r) => setImmediate(r));

beforeEach(() => {
  MockPC.reset();
});

describe('VoxClient lifecycle', () => {
  test('start() acquires mic, joins room, registers handlers, goes active', async () => {
    const states: VoxSessionState[] = [];
    const { client, socket } = makeClient({ listener: { onSessionState: (s) => states.push(s) } });
    await client.start();
    expect(socket.emittedEvents('join')).toEqual(['g1']);
    expect(client.sessionState).toBe('active');
    expect(states).toEqual(['joining', 'active']);
    for (const ev of ['peers', 'peer-joined', 'peer-left', 'sdp', 'ice', 'voice_active']) {
      expect(socket.listenerCount(ev)).toBe(1);
    }
  });

  test('start() is idempotent', async () => {
    const { client, socket } = makeClient();
    await client.start();
    await client.start();
    expect(socket.emittedEvents('join')).toHaveLength(1);
  });

  test('mic denial -> error state and start can be retried', async () => {
    const states: VoxSessionState[] = [];
    const { client } = makeClient({ listener: { onSessionState: (s) => states.push(s) } });
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const webrtc = require('react-native-webrtc');
    const orig = webrtc.mediaDevices.getUserMedia;
    webrtc.mediaDevices.getUserMedia = jest.fn().mockRejectedValue(new Error('denied'));
    await expect(client.start()).rejects.toThrow('denied');
    expect(client.sessionState).toBe('error');
    expect(states).toEqual(['joining', 'error']);
    webrtc.mediaDevices.getUserMedia = orig;
    await client.start(); // retry works
    expect(client.sessionState).toBe('active');
  });

  test('a refused join fails honestly instead of reporting active', async () => {
    const { client, socket } = makeClient();
    socket.ackResponses.join = { ok: false };

    await expect(client.start()).rejects.toThrow(/refused/i);
    expect(client.sessionState).toBe('error');
    expect(client.getPeers()).toEqual([]);
  });

  test('open mic from join; muting disables the track and stops the broadcast', async () => {
    const { client, socket } = makeClient();
    await client.start();

    const [track] = (client as any)._localStream.getTracks();
    expect(client.isMuted).toBe(false);
    expect(track.enabled).toBe(true);

    // Speaking broadcasts; muting then stops it immediately.
    socket.trigger('peer-joined', { riderId: 'rider-b', socketId: 'sock-b' });
    MockPC.instances.forEach((pc: any) => { pc.audioLevel = 0.2; });
    await (client as any)._pollSpeaking();
    expect(client.isVoiceActive).toBe(true);
    expect(socket.emittedEvents('voice_active')).toEqual([true]);

    client.setMuted(true);
    expect(track.enabled).toBe(false);
    expect(client.isVoiceActive).toBe(false);
    expect(socket.emittedEvents('voice_active')).toEqual([true, false]);
  });

  test('speaking is detected from the track level and broadcast automatically', async () => {
    // setImmediate must stay real: the flush helper (and start()'s async
    // boundaries) depend on it while the detection interval is faked.
    jest.useFakeTimers({ doNotFake: ['setImmediate'] });
    try {
      const { client, socket } = makeClient();
      await client.start();
      socket.trigger('peer-joined', { riderId: 'rider-b', socketId: 'sock-b' });

      // Nobody speaking: quiet level.
      MockPC.instances.forEach((pc: any) => { pc.audioLevel = 0; });
      await actFlush(300);
      expect(client.isVoiceActive).toBe(false);

      // The rider starts talking: loud level → speaking + voice_active broadcast.
      MockPC.instances.forEach((pc: any) => { pc.audioLevel = 0.2; });
      await actFlush(300);
      expect(client.isVoiceActive).toBe(true);
      expect(socket.emittedEvents('voice_active')).toEqual([true]);

      // Back to quiet: hysteresis drops the flag again.
      MockPC.instances.forEach((pc: any) => { pc.audioLevel = 0; });
      await actFlush(300);
      expect(client.isVoiceActive).toBe(false);
      expect(socket.emittedEvents('voice_active')).toEqual([true, false]);
    } finally {
      jest.useRealTimers();
    }
  });

  test('stop() closes peers, releases mic, removes listeners, goes idle', async () => {
    const { client, socket } = makeClient();
    await client.start();
    socket.trigger('peer-joined', { riderId: 'rider-b', socketId: 'sock-b' });
    expect(MockPC.instances).toHaveLength(1);
    await client.stop();
    expect(MockPC.instances[0].closed).toBe(true);
    expect(client.getPeers()).toEqual([]);
    expect(client.sessionState).toBe('idle');
    for (const ev of ['peers', 'peer-joined', 'peer-left', 'sdp', 'ice', 'voice_active']) {
      expect(socket.listenerCount(ev)).toBe(0);
    }
  });
});

describe('VoxClient peer recovery (the ride test: the call kept dropping)', () => {
  test('slow audio statistics do not cause overlapping WebRTC requests', async () => {
    const { client, socket } = makeClient();
    await client.start();
    socket.trigger('peer-joined', { riderId: 'rider-b', socketId: 'sock-b' });
    const pc = MockPC.instances[0];
    let finish!: (value: unknown) => void;
    pc.getStats = jest.fn(() => new Promise((resolve) => { finish = resolve; }));
    const first = (client as any)._pollSpeaking();
    await (client as any)._pollSpeaking();
    expect(pc.getStats).toHaveBeenCalledTimes(1);
    finish(new Map());
    await first;
    const second = (client as any)._pollSpeaking();
    expect(pc.getStats).toHaveBeenCalledTimes(2);
    finish(new Map());
    await second;
  });
  test('a failed peer connection gets a fresh ICE round and a new offer', async () => {
    const { client, socket } = makeClient();
    await client.start();
    socket.trigger('peers', [{ riderId: 'rider-b', socketId: 'sock-b' }]);
    await flush();
    const pc = MockPC.instances[0];
    const offersBefore = socket.emittedEvents('sdp').length;

    // The connection dies for good (the phone changed network).
    pc.connectionState = 'failed';
    pc.onconnectionstatechange?.();
    await flush();

    expect(pc.iceRestarts).toBe(1);
    expect(socket.emittedEvents('sdp').length).toBe(offersBefore + 1); // a fresh offer
  });

  test('a healthy connected peer is not restarted just because its track is quiet', async () => {
    jest.useFakeTimers({ doNotFake: ['setImmediate'] });
    const { client, socket } = makeClient();
    await client.start();
    socket.trigger('peers', [{ riderId: 'rider-b', socketId: 'sock-b' }]);
    await flush();
    const pc = MockPC.instances[0];
    pc.connectionState = 'connected';
    pc.onconnectionstatechange?.();
    pc.ontrack?.({ streams: [{}] }); // media arrived once

    // A track event does not measure audio packets; silence must not restart ICE.
    await jest.advanceTimersByTimeAsync(25_000);

    expect(pc.iceRestarts ?? 0).toBe(0);
  });

  test('the recovery is rate-limited — one attempt per window, not a storm', async () => {
    const { client, socket } = makeClient();
    await client.start();
    socket.trigger('peers', [{ riderId: 'rider-b', socketId: 'sock-b' }]);
    await flush();
    const pc = MockPC.instances[0];
    pc.connectionState = 'failed';
    pc.onconnectionstatechange?.();
    await flush();
    expect(pc.iceRestarts).toBe(1);

    // Another failure right away does not stack recoveries.
    pc.onconnectionstatechange?.();
    await flush();
    expect(pc.iceRestarts).toBe(1);
  });
});

describe('VoxClient mesh signaling', () => {
  test("joiner offers to existing peers from 'peers'", async () => {
    const { client, socket } = makeClient();
    await client.start();
    socket.trigger('peers', [
      { riderId: 'rider-b', socketId: 'sock-b' },
      { riderId: 'rider-c', socketId: 'sock-c' },
    ]);
    await flush();
    expect(MockPC.instances).toHaveLength(2);
    const offers = socket.emittedEvents('sdp');
    expect(offers).toHaveLength(2);
    expect(offers[0].targetId).toBe('sock-b');
    expect(offers[0].sdp.type).toBe('offer');
    // local audio track added to each peer
    expect(MockPC.instances[0].tracks).toHaveLength(1);
    const peers = client.getPeers();
    expect(peers.map((p) => p.riderId).sort()).toEqual(['rider-b', 'rider-c']);
  });

  test("'peers' ignores our own socket id", async () => {
    const { client, socket } = makeClient({ socketId: 'local-socket' });
    await client.start();
    socket.trigger('peers', [{ riderId: 'rider-a', socketId: 'local-socket' }]);
    await flush();
    expect(MockPC.instances).toHaveLength(0);
  });

  test("'peer-joined' creates a peer but waits for the offer (no glare)", async () => {
    const { client, socket } = makeClient();
    await client.start();
    socket.trigger('peer-joined', { riderId: 'rider-b', socketId: 'sock-b' });
    await flush();
    expect(MockPC.instances).toHaveLength(1);
    expect(socket.emittedEvents('sdp')).toHaveLength(0);
  });

  test('remote offer -> answer created and sent back', async () => {
    const { client, socket } = makeClient();
    await client.start();
    socket.trigger('sdp', { fromId: 'sock-b', riderId: 'rider-b', sdp: { type: 'offer', sdp: 'remote-offer' } });
    await flush();
    const pc = MockPC.instances[0];
    expect(pc.remoteDescription?.type).toBe('offer');
    expect(pc.localDescription?.type).toBe('answer');
    const answers = socket.emittedEvents('sdp');
    expect(answers).toHaveLength(1);
    expect(answers[0]).toMatchObject({ targetId: 'sock-b' });
    expect(answers[0].sdp.type).toBe('answer');
  });

  test('remote answer -> set as remote description, no re-answer', async () => {
    const { client, socket } = makeClient();
    await client.start();
    socket.trigger('peers', [{ riderId: 'rider-b', socketId: 'sock-b' }]);
    await flush();
    const before = socket.emittedEvents('sdp').length; // 1 offer
    socket.trigger('sdp', { fromId: 'sock-b', sdp: { type: 'answer', sdp: 'remote-answer' } });
    await flush();
    expect(MockPC.instances[0].remoteDescription?.type).toBe('answer');
    expect(socket.emittedEvents('sdp')).toHaveLength(before);
  });

  test('remote ICE candidate -> addIceCandidate on the right peer', async () => {
    const { client, socket } = makeClient();
    await client.start();
    socket.trigger('peer-joined', { riderId: 'rider-b', socketId: 'sock-b' });
    socket.trigger('sdp', { fromId: 'sock-b', sdp: { type: 'offer', sdp: 'offer' } });
    await flush();
    socket.trigger('ice', { fromId: 'sock-b', candidate: { candidate: 'cand-1' } });
    await flush();
    expect(MockPC.instances[0].iceCandidates).toHaveLength(1);
    expect(MockPC.instances[0].iceCandidates[0].candidate).toBe('cand-1');
  });

  test('retains ICE candidates received before the peer and remote description', async () => {
    const { client, socket } = makeClient();
    await client.start();
    socket.trigger('ice', { fromId: 'sock-b', candidate: { candidate: 'early' } });
    socket.trigger('sdp', { fromId: 'sock-b', riderId: 'rider-b', sdp: { type: 'offer', sdp: 'offer' } });
    await flush();
    expect(MockPC.instances[0].iceCandidates.map((c: any) => c.candidate)).toEqual(['early']);
  });

  test('local ICE candidate -> emitted to the right target', async () => {
    const { client, socket } = makeClient();
    await client.start();
    socket.trigger('peer-joined', { riderId: 'rider-b', socketId: 'sock-b' });
    MockPC.instances[0].simulateIceCandidate({ candidate: 'local-cand' });
    const ice = socket.emittedEvents('ice');
    expect(ice).toHaveLength(1);
    expect(ice[0].targetId).toBe('sock-b');
    expect(ice[0].candidate.candidate).toBe('local-cand');
  });

  test("'peer-left' closes and removes the peer", async () => {
    const seen: VoxPeerState[][] = [];
    const { client, socket } = makeClient({ listener: { onPeersChanged: (p) => seen.push(p) } });
    await client.start();
    socket.trigger('peer-joined', { riderId: 'rider-b', socketId: 'sock-b' });
    expect(client.getPeers()).toHaveLength(1);
    socket.trigger('peer-left', { riderId: 'rider-b', socketId: 'sock-b' });
    expect(MockPC.instances[0].closed).toBe(true);
    expect(client.getPeers()).toHaveLength(0);
    expect(seen[seen.length - 1]).toEqual([]);
  });

  test('connection state + remote track update peer state', async () => {
    const { client, socket } = makeClient();
    await client.start();
    socket.trigger('peer-joined', { riderId: 'rider-b', socketId: 'sock-b' });
    MockPC.instances[0].simulateRemoteTrack();
    MockPC.instances[0].simulateConnected();
    const peers = client.getPeers();
    expect(peers[0]).toMatchObject({ riderId: 'rider-b', connected: true, hasAudio: true });
  });

  test('group cap enforced', async () => {
    const { client, socket } = makeClient({ maxPeers: 1 });
    await client.start();
    socket.trigger('peer-joined', { riderId: 'rider-b', socketId: 'sock-b' });
    socket.trigger('peer-joined', { riderId: 'rider-c', socketId: 'sock-c' });
    await flush();
    expect(client.getPeers()).toHaveLength(1);
    expect(MAX_PEERS).toBe(8);
  });
});

describe('VoxClient voice_active', () => {
  test('setVoiceActive emits once and dedupes', async () => {
    const { client, socket } = makeClient();
    await client.start();
    client.setVoiceActive(true);
    client.setVoiceActive(true);
    expect(socket.emittedEvents('voice_active')).toEqual([true]);
    expect(client.isVoiceActive).toBe(true);
    client.setVoiceActive(false);
    expect(socket.emittedEvents('voice_active')).toEqual([true, false]);
  });

  test("inbound 'voice_active' updates peer speaking + notifies listener", async () => {
    const spoken: Array<[string, boolean]> = [];
    const { client, socket } = makeClient({ listener: { onPeerSpeaking: (id, s) => spoken.push([id, s]) } });
    await client.start();
    socket.trigger('peer-joined', { riderId: 'rider-b', socketId: 'sock-b' });
    socket.trigger('voice_active', { riderId: 'rider-b', active: true });
    expect(client.getPeers()[0].speaking).toBe(true);
    expect(spoken).toEqual([['rider-b', true]]);
    socket.trigger('voice_active', { riderId: 'rider-b', active: false });
    expect(client.getPeers()[0].speaking).toBe(false);
  });

  test("inbound 'voice_active' for unknown rider is ignored", async () => {
    const spoken: Array<[string, boolean]> = [];
    const { client, socket } = makeClient({ listener: { onPeerSpeaking: (id, s) => spoken.push([id, s]) } });
    await client.start();
    socket.trigger('voice_active', { riderId: 'ghost', active: true });
    expect(spoken).toEqual([]);
  });

  test('feedAudioFrame drives voice_active through VAD', async () => {
    const vad = new Vad({ threshold: 0.01, holdMs: 0, releaseMs: 0 });
    const { client, socket } = makeClient({ vad });
    await client.start();
    // speech-like tone (DC would be correctly rejected by the high-pass filter)
    const tone = Float32Array.from({ length: 160 }, (_, i) => 0.5 * Math.sin((2 * Math.PI * 1000 * i) / 16000));
    expect(client.feedAudioFrame(tone)).toBe(true);
    expect(socket.emittedEvents('voice_active')).toEqual([true]);
    // first silent frame still carries filter ring-down (real hangover);
    // once the transient decays, VAD releases
    expect(client.feedAudioFrame(new Float32Array(160))).toBe(true);
    expect(client.feedAudioFrame(new Float32Array(160))).toBe(false);
    expect(socket.emittedEvents('voice_active')).toEqual([true, false]);
  });

  test('feedAudioFrame without Vad is a no-op', async () => {
    const { client, socket } = makeClient();
    await client.start();
    expect(client.feedAudioFrame(Float32Array.from([0.9]))).toBe(false);
    expect(socket.emittedEvents('voice_active')).toEqual([]);
  });
});

describe('VoxClient audio frame source (platform boundary)', () => {
  test('start() subscribes to the source; frames drive voice_active via VAD', async () => {
    const frames: Array<(samples: Float32Array) => void> = [];
    const source = {
      start: jest.fn((onFrame: (s: Float32Array) => void) => {
        frames.push(onFrame);
      }),
      stop: jest.fn(),
    };
    const { client, socket } = makeClient({ vad: new Vad({ threshold: 0.01, holdMs: 0 }), audioSource: source });
    await client.start();
    expect(source.start).toHaveBeenCalledTimes(1);
    expect(frames).toHaveLength(1);
    // speech-like tone (DC would be correctly rejected by the high-pass filter)
    const tone = Float32Array.from({ length: 160 }, (_, i) => 0.5 * Math.sin((2 * Math.PI * 1000 * i) / 16000));
    frames[0](tone);
    expect(socket.emittedEvents('voice_active')).toEqual([true]);
    expect(client.isVoiceActive).toBe(true);
  });

  test('stop() releases the audio source', async () => {
    const source = { start: jest.fn(), stop: jest.fn() };
    const { client } = makeClient({ vad: new Vad(), audioSource: source });
    await client.start();
    await client.stop();
    expect(source.stop).toHaveBeenCalledTimes(1);
  });

  test('no audioSource: PTT-only mode still works', async () => {
    const { client, socket } = makeClient({ vad: new Vad() });
    await client.start();
    client.setVoiceActive(true);
    expect(socket.emittedEvents('voice_active')).toEqual([true]);
  });
});

describe('VoxClient reconnection', () => {
  test('refreshes expiring relay credentials without reacquiring the microphone', async () => {
    jest.useFakeTimers({ doNotFake: ['setImmediate'] });
    const oldIce = { turnServers: [{ urls: 'turn:relay', username: 'old', credential: 'old' }] };
    const newIce = { turnServers: [{ urls: 'turn:relay', username: 'new', credential: 'new' }] };
    const refreshIce = jest.fn().mockResolvedValue(newIce);
    const { client, socket } = makeClient({ ice: oldIce, refreshIce });
    await client.start();
    socket.trigger('peers', [{ riderId: 'rider-b', socketId: 'sock-b' }]);
    await flush();
    const pc = MockPC.instances[0];
    await jest.advanceTimersByTimeAsync(60_000);
    expect(refreshIce).toHaveBeenCalledTimes(1);
    expect(client.iceConfig).toEqual(newIce);
    expect(pc.config.iceServers[1].username).toBe('new');
    expect(pc.iceRestarts).toBe(1);
    expect(pc.closed).toBe(false);
    await client.stop();
    await jest.advanceTimersByTimeAsync(60_000);
    expect(refreshIce).toHaveBeenCalledTimes(1);
  });

  test('keeps the existing relay when credential refresh is unavailable', async () => {
    const oldIce = { turnServers: [{ urls: 'turn:relay', username: 'old', credential: 'old' }] };
    const { client } = makeClient({ ice: oldIce, refreshIce: jest.fn().mockResolvedValue(undefined) });
    await client.start();
    await client.reconnect();
    expect(client.iceConfig).toEqual(oldIce);
    expect(client.sessionState).toBe('active');
  });
  test("socket 'reconnect' event rejoins and rebuilds the mesh", async () => {
    const { client, socket } = makeClient();
    await client.start();
    socket.trigger('peer-joined', { riderId: 'rider-b', socketId: 'sock-b' });
    const firstPc = MockPC.instances[0];
    expect(client.getPeers()).toHaveLength(1);

    socket.trigger('reconnect', undefined);
    await flush();
    expect(firstPc.closed).toBe(true); // stale PC closed
    expect(client.getPeers()).toHaveLength(0);
    expect(socket.emittedEvents('join')).toHaveLength(2); // rejoin emitted

    // server answers with the peer list -> mesh rebuilds via fresh offers
    socket.trigger('peers', [{ riderId: 'rider-b', socketId: 'sock-b' }]);
    await flush();
    expect(client.getPeers()).toHaveLength(1);
    expect(socket.emittedEvents('sdp').length).toBeGreaterThan(0);
    expect(client.sessionState).toBe('active');
  });

  test('Socket.IO disconnect and connect rejoin the room and rebuild peers', async () => {
    const { client, socket } = makeClient();
    await client.start();
    socket.trigger('peer-joined', { riderId: 'rider-b', socketId: 'sock-b' });
    const pc = MockPC.instances[0];
    socket.trigger('disconnect', 'transport close');
    expect(client.sessionState).toBe('joining');
    socket.trigger('connect');
    await flush();
    expect(pc.closed).toBe(true);
    expect(socket.emittedEvents('join')).toHaveLength(2);
    expect(client.sessionState).toBe('active');
  });

  test('refused reconnect stays connecting and retries', async () => {
    jest.useFakeTimers({ doNotFake: ['setImmediate'] });
    const { client, socket } = makeClient();
    await client.start();
    socket.ackResponses.join = { ok: false };
    socket.trigger('disconnect', 'transport close');
    socket.trigger('connect');
    await flush();
    expect(client.sessionState).toBe('joining');
    socket.ackResponses.join = { ok: true };
    await jest.advanceTimersByTimeAsync(3000);
    expect(client.sessionState).toBe('active');
    expect(socket.emittedEvents('join')).toHaveLength(3);
  });

  test('manual reconnect() when the socket never emits the event', async () => {
    const { client, socket } = makeClient();
    await client.start();
    await client.reconnect();
    expect(socket.emittedEvents('join')).toHaveLength(2);
    expect(client.getPeers()).toEqual([]);
  });

  test('reconnect() before start() is a no-op', async () => {
    const { client, socket } = makeClient();
    await client.reconnect();
    expect(socket.emittedEvents('join')).toHaveLength(0);
  });

  test('reconnect resets local voice state', async () => {
    const { client, socket } = makeClient();
    await client.start();
    client.setVoiceActive(true);
    expect(client.isVoiceActive).toBe(true);
    await client.reconnect();
    expect(client.isVoiceActive).toBe(false);
  });
});

describe('VoxClient ICE config (V4)', () => {
  test('default: STUN only', () => {
    expect(buildIceServers()).toEqual([{ urls: DEFAULT_STUN_URLS }]);
    expect(buildIceServers({})).toEqual([{ urls: DEFAULT_STUN_URLS }]);
  });

  test('custom STUN urls override the default', () => {
    expect(buildIceServers({ stunUrls: ['stun:example.com:3478'] })).toEqual([
      { urls: ['stun:example.com:3478'] },
    ]);
  });

  test('TURN servers appended with credentials passed through', () => {
    const servers = buildIceServers({
      turnServers: [{ urls: 'turn:turn.example.com:3478', username: 'u', credential: 'p' }],
    });
    expect(servers).toHaveLength(2);
    expect(servers[1]).toEqual({ urls: 'turn:turn.example.com:3478', username: 'u', credential: 'p' });
  });

  test('TURN config reaches RTCPeerConnection', async () => {
    const { client, socket } = makeClient({
      ice: {
        turnServers: [{ urls: ['turn:turn.example.com:3478'], username: 'u', credential: 'p' }],
        iceTransportPolicy: 'relay',
      },
    });
    await client.start();
    socket.trigger('peer-joined', { riderId: 'rider-b', socketId: 'sock-b' });
    const cfg = MockPC.instances[0].config;
    expect(cfg.iceServers).toHaveLength(2);
    expect(cfg.iceServers[1].urls).toEqual(['turn:turn.example.com:3478']);
    expect(cfg.iceTransportPolicy).toBe('relay');
    expect(client.iceConfig.turnServers).toHaveLength(1);
  });
});

describe('VoxClient credential hygiene (V4)', () => {
  test('TURN credentials never appear in socket emissions or logs', async () => {
    const logged: unknown[][] = [];
    const origLog = console.log;
    console.log = (...args: unknown[]) => {
      logged.push(args);
    };
    try {
      const { client, socket } = makeClient({
        ice: {
          turnServers: [{ urls: 'turn:turn.example.com:3478', username: 'testuser', credential: 's3cret-cred' }],
        },
      });
      await client.start();
      socket.trigger('peers', [{ riderId: 'rider-b', socketId: 'sock-b' }]);
      await flush();
      socket.trigger('sdp', { fromId: 'sock-b', sdp: { type: 'answer', sdp: 'a' } });
      await flush();
      MockPC.instances[0]?.simulateIceCandidate({ candidate: 'c' });
      client.setVoiceActive(true);
      const wire = JSON.stringify(socket.emitted);
      expect(wire).not.toContain('s3cret-cred');
      const logs = JSON.stringify(logged);
      expect(logs).not.toContain('s3cret-cred');
    } finally {
      console.log = origLog;
    }
  });

  test('no TURN credentials are hardcoded in the client source', () => {
    // Static guard: the client must never contain literal credential material.
    const fs = require('fs');
    const path = require('path');
    const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'vox', 'voxClient.ts'), 'utf8');
    expect(src).not.toMatch(/credential\s*[:=]\s*['"][^'"]+['"]/);
    expect(src.toLowerCase()).not.toContain('password');
  });
});

describe('stale socket ids (rider reconnects get id swapped)', () => {
  test('peer-gone drops the dead peer instead of offering to it forever', async () => {
    const { client, socket } = makeClient();
    await client.start();
    socket.trigger('peers', [{ riderId: 'rider-b', socketId: 'sock-b' }]);
    await flush();
    expect(client.getPeers().map((p) => p.riderId)).toEqual(['rider-b']);

    socket.trigger('peer-gone', { socketId: 'sock-b' });
    await flush();

    expect(client.getPeers()).toEqual([]);
  });

  test("a fresh 'peers' roster prunes peers it does not list", async () => {
    const { client, socket } = makeClient();
    await client.start();
    socket.trigger('peers', [{ riderId: 'rider-b', socketId: 'sock-b' }]);
    await flush();
    // rider-b reconnected: the roster only knows rider-c now
    socket.trigger('peers', [{ riderId: 'rider-c', socketId: 'sock-c' }]);
    await flush();
    const ids = client.getPeers().map((p) => p.riderId);
    expect(ids).toContain('rider-c');
    expect(ids).not.toContain('rider-b');
  });
});
