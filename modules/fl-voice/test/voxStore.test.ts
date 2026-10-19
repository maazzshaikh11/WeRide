/**
 * VoxStore tests — Person D, V3.
 * Verifies the store mirrors VoxClient listener events into an immutable,
 * memoized snapshot (suitable for useSyncExternalStore).
 */
import { VoxStore, voxStore } from '../src/vox/voxStore';
import type { VoxPeerState } from '../src/vox/voxClient';

const peer = (over: Partial<VoxPeerState> = {}): VoxPeerState => ({
  riderId: 'rider-b',
  socketId: 'sock-b',
  connected: true,
  hasAudio: true,
  speaking: false,
  ...over,
});

describe('VoxStore', () => {
  test('starts idle with an empty snapshot', () => {
    const store = new VoxStore();
    const snap = store.getSnapshot();
    expect(snap.sessionState).toBe('idle');
    expect(snap.peers).toEqual([]);
    expect(snap.peerCount).toBe(0);
    expect(snap.localSpeaking).toBe(false);
    expect(snap.speakingPeerIds).toEqual([]);
  });

  test('onSessionState transitions notify subscribers', () => {
    const store = new VoxStore();
    const seen: string[] = [];
    store.subscribe(() => seen.push(store.getSnapshot().sessionState));
    store.onSessionState('joining');
    store.onSessionState('active');
    store.onSessionState('active'); // no-op, no notify
    expect(seen).toEqual(['joining', 'active']);
  });

  test('onPeersChanged mirrors peers + derives speakingPeerIds', () => {
    const store = new VoxStore();
    store.onPeersChanged([peer(), peer({ riderId: 'rider-c', socketId: 'sock-c', speaking: true })]);
    const snap = store.getSnapshot();
    expect(snap.peerCount).toBe(2);
    expect(snap.speakingPeerIds).toEqual(['rider-c']);
    expect(snap.peers[0]).toMatchObject({ riderId: 'rider-b', connected: true });
  });

  test('speaking flags update when peer state changes', () => {
    const store = new VoxStore();
    store.onPeersChanged([peer()]);
    expect(store.getSnapshot().speakingPeerIds).toEqual([]);
    store.onPeersChanged([peer({ speaking: true })]);
    expect(store.getSnapshot().speakingPeerIds).toEqual(['rider-b']);
    expect(store.speakingPeerIds).toEqual(['rider-b']);
  });

  test('setLocalSpeaking mirrors local mic state', () => {
    const store = new VoxStore();
    store.setLocalSpeaking(true);
    expect(store.getSnapshot().localSpeaking).toBe(true);
    store.setLocalSpeaking(true); // no-op
    store.setLocalSpeaking(false);
    expect(store.getSnapshot().localSpeaking).toBe(false);
  });

  test('unsubscribe stops notifications', () => {
    const store = new VoxStore();
    let calls = 0;
    const unsub = store.subscribe(() => calls++);
    store.onSessionState('joining');
    unsub();
    store.onSessionState('active');
    expect(calls).toBe(1);
  });

  test('reset() returns to idle', () => {
    const store = new VoxStore();
    store.onSessionState('active');
    store.onPeersChanged([peer({ speaking: true })]);
    store.setLocalSpeaking(true);
    store.reset();
    const snap = store.getSnapshot();
    expect(snap.sessionState).toBe('idle');
    expect(snap.peers).toEqual([]);
    expect(snap.localSpeaking).toBe(false);
  });

  test('snapshot is referentially stable when nothing changes', () => {
    const store = new VoxStore();
    const a = store.getSnapshot();
    store.onSessionState('idle'); // no-op
    expect(store.getSnapshot()).toBe(a);
  });

  test('singleton exists for app use', () => {
    expect(voxStore).toBeInstanceOf(VoxStore);
  });
});
