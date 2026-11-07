/**
 * B5 — voice guidance scheduling (spec M5.6).
 *
 * WHAT to say and WHEN lives here; the Kotlin `WeRideTts` module only speaks.
 * Rules:
 *  - announce ~20 s before the maneuver, bounded to 150–600 m;
 *  - repeat at 50 m (once per maneuver);
 *  - a newer instruction replaces an older one (drop stale, never queue a pile);
 *  - silent while the crew's PTT/voice channel is active, then speak the one
 *    pending instruction if it is still fresh;
 *  - persisted mute, device-local (the mute is a device preference, not a
 *    synced account setting).
 */
import { NativeModules } from 'react-native';

export const VOICE_AHEAD_S = 20;
export const VOICE_MIN_M = 150;
export const VOICE_MAX_M = 600;
export const VOICE_AGAIN_M = 50;
/** A deferred instruction older than this is dropped rather than spoken late. */
export const VOICE_STALE_MS = 4000;
const MUTE_KEY = 'map_voice_muted';

interface TtsNative {
  speak: (text: string) => Promise<boolean>;
  stop: () => void;
  isReady: () => Promise<boolean>;
}

function engine(): TtsNative | null {
  return (NativeModules as { WeRideTts?: TtsNative } | undefined)?.WeRideTts ?? null;
}

function store(): { getBoolean?: (k: string) => boolean | undefined; set: (k: string, v: boolean) => void } | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- optional in tests
    const { MMKV } = require('react-native-mmkv') as { MMKV: new (o: { id: string }) => never };
    return new MMKV({ id: 'map_flags' }) as never;
  } catch {
    return null;
  }
}

let mutedCache: boolean | null = null;

/** Persisted mute. Default false (voices are enabled when the flag allows it). */
export function isVoiceMuted(): boolean {
  if (mutedCache == null) {
    try {
      mutedCache = Boolean(store()?.getBoolean?.(MUTE_KEY));
    } catch {
      mutedCache = false;
    }
  }
  return mutedCache;
}

export function setVoiceMuted(muted: boolean): void {
  mutedCache = muted;
  try {
    store()?.set(MUTE_KEY, muted);
  } catch {
    // best effort; the in-memory value still applies
  }
}

export interface AnnounceState {
  stepKey: string;
  stage: 'far' | 'near';
}

/** Distance at which the first announcement for a maneuver is due. */
export function triggerDistanceM(speedMps: number): number {
  const v = Number.isFinite(speedMps) ? Math.max(0, speedMps) : 0;
  return Math.min(VOICE_MAX_M, Math.max(VOICE_MIN_M, v * VOICE_AHEAD_S));
}

/**
 * Decide whether THIS tick should produce an announcement. Returns the new state
 * (to be stored by the caller) or null. Pure: the caller owns `last`.
 */
export function announcementFor(input: {
  stepKey: string | null;
  distanceM: number | null;
  speedMps: number;
  last: AnnounceState | null;
}): AnnounceState | null {
  const { stepKey, distanceM, speedMps, last } = input;
  if (!stepKey || distanceM == null || !Number.isFinite(distanceM)) return null;
  if (!last || last.stepKey !== stepKey) {
    return distanceM <= triggerDistanceM(speedMps) ? { stepKey, stage: 'far' } : null;
  }
  if (last.stage === 'far' && distanceM <= VOICE_AGAIN_M) return { stepKey, stage: 'near' };
  return null;
}

/** A deferred instruction is stale when it waited too long or the maneuver changed. */
export function isDeferredStale(deferred: { stepKey: string; atMs: number } | null, stepKey: string | null, nowMs: number): boolean {
  if (!deferred) return true;
  return deferred.stepKey !== stepKey || nowMs - deferred.atMs > VOICE_STALE_MS;
}

/** Speak one instruction. Resolves false when muted, unready or missing. */
export async function speakInstruction(text: string, enabled: boolean): Promise<boolean> {
  if (!enabled || isVoiceMuted() || !text) return false;
  const native = engine();
  if (!native) return false;
  try {
    return await native.speak(text);
  } catch {
    return false;
  }
}

export function stopSpeaking(): void {
  try {
    engine()?.stop();
  } catch {
    // ignore
  }
}

/** Pre-formatted instruction for a maneuver: "In 300 metres, turn left onto FC Road". */
export function instructionText(distanceM: number, instruction: string): string {
  const d = Math.max(0, Math.round(distanceM));
  const spoken = d >= 100 ? `${Math.round(d / 50) * 50} metres` : `${Math.max(10, Math.round(d / 10) * 10)} metres`;
  return `In ${spoken}, ${instruction.replace(/^\w/, (c) => c.toLowerCase())}`;
}
