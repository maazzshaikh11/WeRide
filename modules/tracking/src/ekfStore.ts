/**
 * EKF state persistence backed by MMKV.
 *
 * Owns the MMKV instance for the tracking module (id: 'tracking'),
 * shared with hlcStore.ts.
 *
 * Public API:
 *   loadEkfState()    — restore EKF state from MMKV, or null if absent/corrupt/stale.
 *   persistEkf(ekf)   — write current EKF state to MMKV with a save timestamp.
 *
 * Validation policy (never throw):
 *   - missing / non-JSON / wrong shapes        → null
 *   - non-finite lat/lng/speed/heading/nisScore → null
 *   - covariance P not exactly 16 finite values → null
 *   - lat/lng outside valid ranges, or the (0,0) no-fix sentinel → null
 *   - state older than EKF_STATE_MAX_AGE_MS     → null (fresh start instead of
 *     a stale, over-confident filter that would flag the first real fix as a
 *     spoof)
 */

// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore unresolved when compiled from app context (deps live in module node_modules)
import { MMKV } from 'react-native-mmkv';
import { Ekf, EkfState } from './ekf';

export const EKF_MMKV_KEY = 'tracking:ekf_state';

/**
 * A persisted EKF state older than this is discarded on load. Chosen so a short
 * app restart resumes smoothly, while a long gap cold-starts cleanly rather
 * than trusting a stale position/covariance.
 */
export const EKF_STATE_MAX_AGE_MS = 5 * 60 * 1000; // 5 minutes

/** Lazily-initialised singleton MMKV instance for the tracking module. */
let _mmkv: MMKV | null = null;

/** @internal Exposed only for test isolation — reset the singleton between tests. */
export function _resetMmkvForTest(): void {
  _mmkv = null;
}

function getMmkv(): MMKV {
  if (!_mmkv) {
    _mmkv = new MMKV({ id: 'tracking' });
  }
  return _mmkv;
}

function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

/**
 * Load EKF state from persisted MMKV storage.
 * Returns a validated, non-stale EkfState, or null on any problem.
 */
export function loadEkfState(nowMs: number = Date.now()): EkfState | null {
  let raw: string | undefined;
  try {
    raw = getMmkv().getString(EKF_MMKV_KEY);
  } catch {
    return null;
  }
  if (!raw) return null;

  let state: EkfState;
  try {
    state = JSON.parse(raw) as EkfState;
  } catch {
    // Corrupted JSON — treat as no state.
    return null;
  }
  if (state === null || typeof state !== 'object') return null;

  if (
    !isFiniteNumber(state.lat) ||
    !isFiniteNumber(state.lng) ||
    !isFiniteNumber(state.speed) ||
    !isFiniteNumber(state.heading) ||
    !isFiniteNumber(state.nisScore) ||
    typeof state.spoofFlag !== 'boolean' ||
    !Array.isArray(state.p) ||
    state.p.length !== 16 ||
    !state.p.every(isFiniteNumber)
  ) {
    return null;
  }

  // Geographic range guard.
  if (Math.abs(state.lat) > 90 || Math.abs(state.lng) > 180) return null;
  // (0,0) is the cold-start / no-fix sentinel — never a real riding position.
  if (state.lat === 0 && state.lng === 0) return null;

  // Staleness guard. States without a timestamp (pre-upgrade) are accepted —
  // they cannot be aged out safely, and the EKF re-converges on the next fix.
  if (isFiniteNumber(state.savedAtMs) && nowMs - state.savedAtMs > EKF_STATE_MAX_AGE_MS) {
    return null;
  }

  return state;
}

/**
 * Persist current EKF state to MMKV with a save timestamp.
 * Called by TrackingService on every tick.
 */
export function persistEkf(ekf: Ekf, nowMs: number = Date.now()): void {
  const state: EkfState = { ...ekf.toState(), savedAtMs: nowMs };
  getMmkv().set(EKF_MMKV_KEY, JSON.stringify(state));
}
