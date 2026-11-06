/**
 * TEMPORARY ride-capture buffers (MAP_DEBUG_LOG, see app/src/services/mapDebugLog.ts).
 *
 * Pure TS on purpose: no React Native, no storage, no file system — so the
 * module tests (node) keep running unchanged. The app drains these buffers once
 * a second into CSVs.
 *
 * Everything is a no-op until the app calls setDebugTraceEnabled(true), which
 * only happens under __DEV__ && MAP_DEBUG_LOG.
 *
 * shortcut: in-memory ring buffer capped at MAX_ROWS; if the app never drains
 * (e.g. the map screen was never opened), the oldest rows are dropped.
 */
export type RawFixRow = {
  tMs: number;
  lat: number;
  lng: number;
  accuracyM: number;
  speedMps: number;
  headingDeg: number;
};

export type TickRow = {
  tMs: number;
  lat: number;
  lng: number;
  speedMps: number;
  headingDeg: number;
  accuracyM: number;
  nisScore: number;
  /** True when the stationary hold replaced the filtered fix with the frozen one. */
  held: boolean;
  /** Why the rider counts as still: 'platformSpeed' | 'window' | '' (moving). */
  stillReason: string;
  /** True when ekf.update()/reacquire()/initialize() ran since the previous tick. */
  updated: boolean;
  /** EKF → raw GPS distance at the fix that was fused (metres, NaN when no fix). */
  innovM: number;
  spoof: boolean;
  /** Latest raw hardware fix, whatever the filter did with it. */
  rawLat: number;
  rawLng: number;
};

/** One stationary-hold transition. */
export type HoldRow = {
  tMs: number;
  kind: 'hold-start' | 'hold-release';
  /** 'still' on start; 'still=false' or 'outside-radius' on release. */
  reason: string;
  /** Anchor → latest raw fix, metres. */
  anchorToRawM: number;
  /** EKF state → latest raw fix, metres. */
  ekfToRawM: number;
  still: boolean;
};

/** A named point in time, kept for the JS-stall watchdog. */
export type Mark = { t: number; name: string };

/** ~5.5 h at 1 Hz — far more than the 60 s capture this exists for. */
const MAX_ROWS = 20_000;

let enabled = false;
const raw: RawFixRow[] = [];
const ticks: TickRow[] = [];
const holds: HoldRow[] = [];
/** Last named points in time (ring) — read by the stall watchdog. */
const marks: Mark[] = [];
const MAX_MARKS = 32;

export function setDebugTraceEnabled(on: boolean): void {
  enabled = on;
}

function push<T>(buf: T[], row: T): void {
  buf.push(row);
  if (buf.length > MAX_ROWS) buf.splice(0, buf.length - MAX_ROWS);
}

/** One hardware fix, as it arrives from the platform (before the EKF). */
export function pushRawFix(row: RawFixRow): void {
  if (!enabled) return;
  push(raw, row);
}

/** One published (filtered) fix, one per tick. */
export function pushTick(row: TickRow): void {
  if (!enabled) return;
  push(ticks, row);
}

export function drainRawFixes(): RawFixRow[] {
  return raw.splice(0, raw.length);
}

export function drainTicks(): TickRow[] {
  return ticks.splice(0, ticks.length);
}

/** One stationary-hold transition (start or release, with its reason). */
export function pushHold(row: HoldRow): void {
  if (!enabled) return;
  push(holds, row);
}

export function drainHolds(): HoldRow[] {
  return holds.splice(0, holds.length);
}

/** Name a point in time. Cheap no-op unless the capture is enabled. */
export function mark(name: string): void {
  if (!enabled) return;
  marks.push({ t: Date.now(), name });
  if (marks.length > MAX_MARKS) marks.splice(0, marks.length - MAX_MARKS);
}

/** The last `n` marks, formatted for a CSV cell: `name@-1234ms;name@-900ms`. */
export function recentMarks(n = 10, now: number = Date.now()): string {
  return marks
    .slice(-n)
    .map((m) => `${m.name}@-${Math.max(0, now - m.t)}ms`)
    .join(';');
}
