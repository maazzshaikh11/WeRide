/**
 * The follow writer AS IT IS TODAY (M0 baseline mirror of MapScreen's effect).
 *
 * This exists only so M0 can measure the code it is about to replace: dead-band
 * 0.8 m / 2°, single-flight busyUntil, easeTo on re-entry, linearTo with the real
 * gap afterwards. M1 deletes this file and runs the real controller instead.
 */
import { T } from '../mapTuning';
import { Fix } from './harness';

export interface FollowState {
  lastCam: { lat: number; lng: number; h: number } | null;
  busyUntil: number;
  lastWriteAt: number;
}

export const freshFollow = (): FollowState => ({ lastCam: null, busyUntil: 0, lastWriteAt: 0 });

export interface FollowDecision {
  write: { mode: 'easeTo' | 'linearTo'; durationMs: number; trigger: 'follow' | 'follow-resume' } | null;
  state: FollowState;
}

const M_PER_DEG_LAT = 111_320;

export function followDecision(state: FollowState, fix: Fix, now: number): FollowDecision {
  if (now < state.busyUntil) return { write: null, state };
  const prev = state.lastCam;
  const h = fix.heading;
  const movedM = prev
    ? Math.hypot((fix.lat - prev.lat) * M_PER_DEG_LAT, (fix.lng - prev.lng) * M_PER_DEG_LAT * 0.94)
    : Infinity;
  const turnedDeg = prev ? Math.abs(((h - prev.h + 540) % 360) - 180) : Infinity;
  if (prev && movedM < T.DEADBAND_M && turnedDeg < T.DEADBAND_DEG) return { write: null, state };

  const reentry = !prev;
  const durationMs = reentry
    ? T.REENTRY_MS
    : Math.min(T.FOLLOW_DT_MAX_MS, Math.max(T.FOLLOW_DT_MIN_MS, now - state.lastWriteAt));
  return {
    write: { mode: reentry ? 'easeTo' : 'linearTo', durationMs, trigger: reentry ? 'follow-resume' : 'follow' },
    state: { lastCam: { lat: fix.lat, lng: fix.lng, h }, busyUntil: now + durationMs, lastWriteAt: now },
  };
}
