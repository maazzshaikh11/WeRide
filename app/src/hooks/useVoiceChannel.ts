/**
 * The crew voice channel as the Road screens see it: one shared VoxClient per ride, a status the UI can be honest
 * about, and tap-the-Talk-key to unmute (tap again to mute — join is muted, so nobody transmits without choosing to).
 *
 * "live" means the VoxClient started: microphone granted and the /vox signalling room joined.
 * Mute is a real gate: setMuted disables the outgoing track until the rider unmutes,
 * and the voice-call stream is routed to the loudspeaker while the channel is live (setLoudspeaker).
 */
import { useEffect } from 'react';
import { create } from 'zustand';
import { NativeModules, Platform } from 'react-native';
import type { VoxClient } from '@flvoice/vox/voxClient';
import { checkMicrophonePermission, requestMicrophonePermission } from '@flvoice/vox/micPermission';
import { getVoxSocket } from '../services/socketService';
import { SOCKET_BASE_URL } from '../services/endpoints';
import { fetchTurnIce } from '../services/turnService';
import { warn } from '../utils/log';

/** Crew voice rides peer-to-phone-to-phone only when it must: different carrier
 *  NATs need a TURN relay. The relay credentials are minted by the backend at
 *  join time (see ../services/turnService); absent → STUN only. */

/** Crew voice routes through the voice-call stream; without this it plays on the
 *  earpiece and reads as "too quiet at full volume". Android only: the native
 *  module is call mode + speakerphone (iOS routes itself). */
export function setLoudspeaker(on: boolean): void {
  const mod = NativeModules.WeRideAudio as { setSpeakerphone?: (on: boolean) => Promise<boolean> } | undefined;
  if (Platform.OS !== 'android' || !mod?.setSpeakerphone) return;
  mod.setSpeakerphone(on).catch((e: unknown) => warn('[voice] speakerphone failed:', e));
}

export type VoiceStatus = 'off' | 'connecting' | 'live' | 'denied';

/** How long to wait before trying the microphone again after a failed join. */
const MIC_RETRY_MS = 1500;

interface VoiceState {
  status: VoiceStatus;
  /** Local mic activity detected from the track's audio level. */
  talking: boolean;
  /** True while the rider muted their mic (tap the Talk key). */
  muted: boolean;
  /** riderIds of crew members currently heard speaking. */
  speakingPeerIds: string[];
}

export const useVoiceStore = create<VoiceState>(() => ({ status: 'off', talking: false, muted: false, speakingPeerIds: [] }));

let client: VoxClient | null = null;
let clientKey: string | null = null;
let starting: Promise<void> | null = null;
let startingKey: string | null = null;
let stopping: Promise<void> | null = null;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let retryAttempt = 0;
/**
 * Bumped on every start and stop. A start that finishes after a newer one (the
 * rider left the ride, or the ride ended meanwhile) must tear its own client
 * down instead of leaving a zombie client behind that holds the microphone.
 */
let generation = 0;

/** Joins the crew channel. With `prompt` false it only connects when the microphone is already allowed. */
export function startVoice(groupId: string, uid: string, opts: { prompt?: boolean } = {}): Promise<void> {
  const key = `${groupId}:${uid}`;
  if (client && clientKey === key) {
    if (client.sessionState === 'error') {
      useVoiceStore.setState({ status: 'connecting', talking: false });
      return client.reconnect();
    }
    if (client.sessionState !== 'idle') return Promise.resolve();
    void stopVoice();
  }
  // A join for this very ride is already in flight (the screen and the ride
  // bridge both ask for it): wait for that one instead of opening a second mic.
  if (starting && startingKey === key) return starting;
  // Another ride: release the old microphone before taking the new one.
  if (client && clientKey !== key) void stopVoice();
  const myGeneration = ++generation;
  startingKey = key;
  starting = (async () => {
    try {
      // A stop in flight still holds the microphone: wait for it before asking for it again.
      if (stopping) await stopping.catch(() => undefined);
      const granted = opts.prompt ? await requestMicrophonePermission() : await checkMicrophonePermission();
      if (!granted) {
        useVoiceStore.setState({ status: opts.prompt ? 'denied' : 'off' });
        return;
      }
      useVoiceStore.setState({ status: 'connecting' });
      // Minted relay credentials; undefined (STUN-only) when the server has no TURN: never fails the join.
      const ice = await fetchTurnIce(SOCKET_BASE_URL);
      // loaded on demand: the WebRTC native module must not be pulled in by merely opening the screen
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { VoxClient: Vox } = require('@flvoice/vox/voxClient') as typeof import('@flvoice/vox/voxClient');
      const vox = new Vox({
        groupId,
        riderId: uid,
        socket: getVoxSocket(),
        ice,
        refreshIce: () => fetchTurnIce(SOCKET_BASE_URL),
        listener: {
          onSessionState: (state) => {
            if (myGeneration !== generation) return;
            if (state === 'error') useVoiceStore.setState({ status: 'off', talking: false });
            else if (state === 'joining') useVoiceStore.setState({ status: 'connecting', talking: false });
            else if (state === 'active' && clientKey === key) useVoiceStore.setState({ status: 'live' });
          },
          onLocalSpeaking: (speaking) => {
            if (myGeneration === generation) useVoiceStore.setState({ talking: speaking });
          },
          onPeersChanged: (peers) => {
            if (myGeneration === generation) useVoiceStore.setState({
              speakingPeerIds: peers.filter((p) => p.speaking).map((p) => p.riderId),
            });
          },
        },
      });
      try {
        await vox.start();
      } catch (e) {
        // The microphone is sometimes still held by the client we just released:
        // give the platform a moment and try once more before giving up.
        await new Promise((r) => setTimeout(r, MIC_RETRY_MS));
        if (myGeneration !== generation) throw e;
        await vox.start();
      }
      if (myGeneration !== generation) {
        // Superseded while we were joining (the rider moved on): release the mic again.
        await vox.stop().catch(() => undefined);
        // Only clear the channel state if nobody else has taken it over.
        if (!client) useVoiceStore.setState({ status: 'off', talking: false, muted: false, speakingPeerIds: [] });
        return;
      }
      client = vox;
      clientKey = key;
      retryAttempt = 0;
      if (retryTimer) clearTimeout(retryTimer);
      retryTimer = null;
      setLoudspeaker(true);
      // Join muted: nobody transmits without deciding to — set the real track gate, not just the flag.
      void vox.setMuted(true);
      useVoiceStore.setState({ status: 'live', muted: true });
    } catch (e) {
      warn('[voice] could not join the crew channel:', e);
      if (myGeneration === generation) {
        useVoiceStore.setState({ status: 'connecting' });
        if (retryTimer) clearTimeout(retryTimer);
        const delay = Math.min(30_000, 3000 * 2 ** Math.min(retryAttempt++, 4));
        retryTimer = setTimeout(() => {
          retryTimer = null;
          if (myGeneration === generation) void startVoice(groupId, uid, opts);
        }, delay);
      }
    } finally {
      if (startingKey === key) {
        starting = null;
        startingKey = null;
      }
    }
  })();
  return starting;
}

export async function stopVoice(): Promise<void> {
  const c = client;
  client = null;
  clientKey = null;
  // A start that is still in flight must not install its client after this point.
  generation++;
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = null;
  retryAttempt = 0;
  useVoiceStore.setState({ status: 'off', talking: false, muted: false, speakingPeerIds: [] });
  setLoudspeaker(false);
  const done = (async () => {
    try {
      await c?.stop();
    } catch (e) {
      warn('[voice] stop failed:', e);
    }
  })();
  stopping = done;
  try {
    await done;
  } finally {
    if (stopping === done) stopping = null;
  }
}

/** Tap the Talk key: mute/unmute the (already open) mic. Returns the new muted
 *  state, or undefined when the channel is not live. */
export function toggleMuted(): boolean | undefined {
  if (!client || useVoiceStore.getState().status !== 'live') return undefined;
  try {
    const next = !client.isMuted;
    client.setMuted(next);
    useVoiceStore.setState({ muted: next });
    return next;
  } catch (e) {
    warn('[voice] mute toggle failed:', e);
    return undefined;
  }
}

/** Joins the channel for the ride while the screen is mounted (only if the mic is already allowed). */
export function useVoiceChannel(groupId: string | null, uid: string | null) {
  const status = useVoiceStore((s) => s.status);
  const talking = useVoiceStore((s) => s.talking);
  const muted = useVoiceStore((s) => s.muted);
  useEffect(() => {
    if (!groupId || !uid) return;
    startVoice(groupId, uid).catch(() => undefined);
  }, [groupId, uid]);
  return { status, talking, muted };
}
