/**
 * s2 diagnostics (spec D8, item E): a bounded, shareable snapshot of why the map
 * is behaving the way it is. No credentials, no tokens, no precise history — the
 * copy is capped at 8 KB by ENCODED byte length, not by character count.
 */
import { MAP_FLAGS, MapFlag, breakerLog, disabledFlags, flag, isSafeMode } from '../config/mapFlags';
import { snapStats } from '../utils/freeSnap';

export interface DiagError {
  at: string;
  source: string;
  message: string;
}

/** Last 50 errors, oldest first. */
const errors: DiagError[] = [];
const MAX_ERRORS = 50;

/** Small counters shown in the screen (and safe to share). */
const counters: Record<string, number> = {};

let mockSeen = 0;
let mockNoticeShown = false;
let mockListener: (() => void) | null = null;

export function recordError(source: string, error: unknown): void {
  const message = String(error instanceof Error ? `${error.name}: ${error.message}` : error);
  errors.push({ at: new Date().toISOString(), source, message: message.slice(0, 300) });
  if (errors.length > MAX_ERRORS) errors.shift();
}

export function bump(name: string, by = 1): void {
  counters[name] = (counters[name] ?? 0) + by;
}

export function recentErrors(): readonly DiagError[] {
  return errors;
}

export function allCounters(): Record<string, number> {
  return { ...counters };
}

/** A mocked fix was rejected. Fires the one-time rider notice the first time. */
export function noteMockLocation(): void {
  mockSeen += 1;
  if (!mockNoticeShown) {
    mockNoticeShown = true;
    mockListener?.();
  }
}

export function onMockLocation(listener: () => void): () => void {
  mockListener = listener;
  return () => {
    if (mockListener === listener) mockListener = null;
  };
}

export function mockLocationCount(): number {
  return mockSeen;
}

/** E2: last-ride summary. Bounded arrays only; no coordinates are kept. */
const ride = {
  fixes: 0,
  accuracies: [] as number[],
  spoofs: 0,
  weakFixes: 0,
  heldTicks: 0,
  ticks: 0,
  intervals: [] as number[],
  lastAt: 0,
};

export function noteFix(accuracyM: number, spoof: boolean, weak: boolean): void {
  const now = Date.now();
  if (ride.lastAt && now > ride.lastAt) {
    ride.intervals.push(now - ride.lastAt);
    if (ride.intervals.length > 200) ride.intervals.shift();
  }
  ride.lastAt = now;
  ride.fixes += 1;
  if (Number.isFinite(accuracyM) && accuracyM > 0) {
    ride.accuracies.push(accuracyM);
    if (ride.accuracies.length > 200) ride.accuracies.shift();
  }
  if (spoof) ride.spoofs += 1;
  if (weak) ride.weakFixes += 1;
}

export function noteTick(held: boolean): void {
  ride.ticks += 1;
  if (held) ride.heldTicks += 1;
}

export function resetRideStats(): void {
  ride.fixes = 0;
  ride.accuracies.length = 0;
  ride.spoofs = 0;
  ride.weakFixes = 0;
  ride.heldTicks = 0;
  ride.ticks = 0;
  ride.intervals.length = 0;
  ride.lastAt = 0;
}

function pct(values: number[], q: number): number {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  return Math.round(s[Math.min(s.length - 1, Math.floor(s.length * q))] * 10) / 10;
}

export function rideSummary(): string {
  const heldShare = ride.ticks ? Math.round((ride.heldTicks / ride.ticks) * 100) : 0;
  return [
    `fixes=${ride.fixes} ticks=${ride.ticks}`,
    `accuracy p50/p95=${pct(ride.accuracies, 0.5)}/${pct(ride.accuracies, 0.95)} m`,
    `fix interval p50/p95=${pct(ride.intervals, 0.5)}/${pct(ride.intervals, 0.95)} ms`,
    `spoofFlags=${ride.spoofs} gpsWeakFixes=${ride.weakFixes} heldTicks=${heldShare}%`,
  ].join(' ');
}

const EFFECTIVE = Object.keys(MAP_FLAGS) as MapFlag[];

/** Every flag with its EFFECTIVE value (base flag, Safe Mode and breaker applied). */
export function effectiveFlags(): Record<string, boolean> {
  return Object.fromEntries(EFFECTIVE.map((f) => [f, flag(f)]));
}

export const MAX_DIAG_BYTES = 8 * 1024;

function byteLength(s: string): number {
  // Hermes has TextEncoder in RN 0.73; fall back to a UTF-8 count if not.
  const TE = (globalThis as { TextEncoder?: new () => { encode(v: string): Uint8Array } }).TextEncoder;
  if (TE) return new TE().encode(s).length;
  return unescape(encodeURIComponent(s)).length;
}

/** Truncate to `maxBytes` UTF-8 bytes without splitting a code point. */
function truncateBytes(s: string, maxBytes: number): string {
  if (byteLength(s) <= maxBytes) return s;
  let lo = 0;
  let hi = s.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (byteLength(s.slice(0, mid)) <= maxBytes) lo = mid;
    else hi = mid - 1;
  }
  return `${s.slice(0, lo)}\n… truncated`;
}

/**
 * The copy payload. Sections are ordered by usefulness; if the whole thing is
 * over 8 KB the OLDEST errors are dropped first, then the text is cut.
 */
export function diagnosticsText(now: Date = new Date()): string {
  const head = [
    `WeRide map diagnostics ${now.toISOString()}`,
    `safeMode=${isSafeMode()} mockLocationEvents=${mockSeen}`,
    '',
    'flags:',
    ...EFFECTIVE.map((f) => `  ${f}=${flag(f)}${disabledFlags()[f] ? ` (breaker: ${disabledFlags()[f]})` : ''}`),
    '',
    'last ride:',
    `  ${rideSummary()}`,
    'freeSnap:',
    `  calls=${snapStats().calls}/${300} lastOffset=${snapStats().lastOffsetM}m capped=${snapStats().capped}`,
    '',
    'counters:',
    ...Object.entries(counters).map(([k, v]) => `  ${k}=${v}`),
    '',
    'breaker:',
    ...(breakerLog.length ? breakerLog.slice(-10).map((l) => `  ${l}`) : ['  (none)']),
    '',
    'errors (oldest first):',
  ].join('\n');

  const rows = errors.map((e) => `${e.at} [${e.source}] ${e.message}`);
  let text = `${head}\n${rows.map((r) => `  ${r}`).join('\n')}`;
  while (byteLength(text) > MAX_DIAG_BYTES && rows.length > 1) {
    rows.shift(); // drop the oldest error first
    text = `${head}\n${rows.map((r) => `  ${r}`).join('\n')}`;
  }
  return truncateBytes(text, MAX_DIAG_BYTES);
}
