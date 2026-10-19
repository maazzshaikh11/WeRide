/**
 * VOX session store — Person D.
 * Implements VoxClientListener so UI components observe ACTUAL client/peer
 * state. No mock state: every value originates from VoxClient events.
 * Zero dependencies (no zustand) — plain pub/sub with a memoized snapshot
 * suitable for React's useSyncExternalStore.
 */

import type { VoxClientListener, VoxPeerState, VoxSessionState } from './voxClient';

export interface VoxPeerView {
  riderId: string;
  socketId: string;
  connected: boolean;
  hasAudio: boolean;
  speaking: boolean;
}

export interface VoxSnapshot {
  sessionState: VoxSessionState;
  peers: VoxPeerView[];
  /** Local mic transmitting (VAD or PTT). Mirrored from the client. */
  localSpeaking: boolean;
  peerCount: number;
  speakingPeerIds: string[];
}

const EMPTY_PEERS: VoxPeerView[] = [];
const EMPTY_IDS: string[] = [];
const IDLE_SNAPSHOT: VoxSnapshot = {
  sessionState: 'idle',
  peers: EMPTY_PEERS,
  localSpeaking: false,
  peerCount: 0,
  speakingPeerIds: EMPTY_IDS,
};

export class VoxStore implements VoxClientListener {
  private _sessionState: VoxSessionState = 'idle';
  private _peers: VoxPeerState[] = [];
  private _localSpeaking = false;
  private _listeners = new Set<() => void>();
  private _snapshot: VoxSnapshot = IDLE_SNAPSHOT;

  // ------------------------------------------------------------ VoxClientListener

  onSessionState = (state: VoxSessionState): void => {
    if (this._sessionState === state) return;
    this._sessionState = state;
    this._rebuild();
  };

  onPeersChanged = (peers: VoxPeerState[]): void => {
    this._peers = peers.map((p) => ({ ...p }));
    this._rebuild();
  };

  onPeerSpeaking = (_riderId: string, _speaking: boolean): void => {
    // Peer speaking state arrives via onPeersChanged (single source of truth);
    // this hook exists for components that want the event without re-render.
  };

  /** Called by the session hook when the local mic state changes. */
  setLocalSpeaking(speaking: boolean): void {
    if (this._localSpeaking === speaking) return;
    this._localSpeaking = speaking;
    this._rebuild();
  }

  /** Reset to idle (e.g. after stop()). */
  reset(): void {
    this._sessionState = 'idle';
    this._peers = [];
    this._localSpeaking = false;
    this._rebuild();
  }

  // ------------------------------------------------------------------ subscribe

  subscribe = (listener: () => void): (() => void) => {
    this._listeners.add(listener);
    return () => {
      this._listeners.delete(listener);
    };
  };

  getSnapshot = (): VoxSnapshot => this._snapshot;

  /** Convenience for non-React callers. */
  get speakingPeerIds(): string[] {
    return this._snapshot.speakingPeerIds;
  }

  private _rebuild(): void {
    const peers: VoxPeerView[] = this._peers.map((p) => ({ ...p }));
    const speakingPeerIds = peers.filter((p) => p.speaking).map((p) => p.riderId);
    this._snapshot = {
      sessionState: this._sessionState,
      peers,
      localSpeaking: this._localSpeaking,
      peerCount: peers.length,
      speakingPeerIds,
    };
    this._listeners.forEach((l) => {
      try {
        l();
      } catch {
        /* a bad subscriber must not break the store */
      }
    });
  }
}

/** App-wide singleton. Screens share one VOX session per mount. */
export const voxStore = new VoxStore();
