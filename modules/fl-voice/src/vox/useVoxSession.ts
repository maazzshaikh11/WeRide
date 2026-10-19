/**
 * useVoxSession — Person D.
 * Owns the VoxClient lifecycle for a mounted VOX UI and binds it to voxStore,
 * so VoxOverlay / VoxIndicator render ACTUAL live session/peer state.
 *
 * Usage (e.g. in MapScreen):
 *   const session = useVoxSession({ groupId, riderId, socket, ice });
 *   // session.snapshot.peers, session.snapshot.speakingPeerIds, ...
 *   // session.setTransmitting(true)  — PTT / manual mode
 */

import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { VoxClient, VoxIceConfig, VoxSocket } from './voxClient';
import { VoxStore, voxStore, VoxSnapshot } from './voxStore';
import { Vad } from './vad';
import type { AudioFrameSource } from './audioFrameSource';

export interface UseVoxSessionParams {
  groupId: string;
  riderId: string;
  /** Connected socket.io socket for the /vox namespace. */
  socket: VoxSocket;
  /** V4 — TURN/NAT traversal config. */
  ice?: VoxIceConfig;
  /** When false, VAD auto-broadcast is disabled (manual PTT only). */
  vadEnabled?: boolean;
  /**
   * Platform mic-frame source (see audioFrameSource.ts). When provided with
   * vadEnabled, captured frames drive voice_active automatically.
   */
  audioSource?: AudioFrameSource;
  /** Store to bind (defaults to the app singleton; injectable for tests). */
  store?: VoxStore;
}

export interface VoxSession {
  snapshot: VoxSnapshot;
  /** Manual transmit control (PTT button / manual mode). */
  setTransmitting(transmitting: boolean): void;
  /** Feed a local mic frame through VAD (auto mode). */
  feedAudioFrame(samples: Float32Array): boolean;
  /** Live client (null until the session effect has run). Prefer the methods above. */
  getClient(): VoxClient | null;
}

export function useVoxSession(params: UseVoxSessionParams): VoxSession {
  const { groupId, riderId, socket, ice, vadEnabled = true, audioSource, store = voxStore } = params;
  const clientRef = useRef<VoxClient | null>(null);
  const storeRef = useRef(store);
  storeRef.current = store;
  const sessionId = useRef(0);

  useEffect(() => {
    const id = ++sessionId.current;
    const client = new VoxClient({
      groupId,
      riderId,
      socket,
      ice,
      listener: storeRef.current,
      vad: vadEnabled ? new Vad() : undefined,
      audioSource,
    });
    clientRef.current = client;
    let cancelled = false;
    void client.start().catch(() => {
      if (!cancelled) storeRef.current.onSessionState('error');
    });
    return () => {
      cancelled = true;
      clientRef.current = null;
      // Reset the store only if no newer session has taken over (e.g. groupId
      // change remounts the session; the old cleanup must not wipe new state).
      void client.stop().then(() => {
        if (sessionId.current === id) storeRef.current.reset();
      });
    };
    // Session identity: restart only when group/rider/socket change (large deps intended).
  }, [groupId, riderId, socket]);

  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot);

  return useMemo<VoxSession>(
    () => ({
      snapshot,
      setTransmitting: (transmitting: boolean) => {
        clientRef.current?.setVoiceActive(transmitting);
        storeRef.current.setLocalSpeaking(transmitting);
      },
      feedAudioFrame: (samples: Float32Array) => {
        const speaking = clientRef.current?.feedAudioFrame(samples) ?? false;
        storeRef.current.setLocalSpeaking(speaking);
        return speaking;
      },
      getClient: () => clientRef.current,
    }),
    [snapshot],
  );
}

export type { VoxSnapshot };
