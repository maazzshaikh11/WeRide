/**
 * Map simulator harness (spec section 7). Pure TS, no React — deterministic, so
 * the same scenario always produces the same numbers.
 *
 * The camera model here is a RECORDER: a writer function decides when and how to
 * move, the recorder stores the stop and flags overlap against the previous
 * animation window. That is the only thing that matters for gate G1.
 */
export interface Fix {
  t: number;
  lat: number;
  lng: number;
  speed: number;
  heading: number;
}

export type Motion = (tMs: number) => { lat: number; lng: number; speed: number; heading: number };

export interface Scenario {
  name: string;
  durationMs: number;
  /** Own fix rate. */
  hz: number;
  /** ± jitter applied to each own fix time (ms). */
  jitterMs?: number;
  /** Probability a fix is lost (0..1). */
  loss?: number;
  motion: Motion;
  /** 1-sigma gaussian position noise in metres. */
  noiseM?: number;
  /** Reported accuracy per fix (item 1: urban canyon). Defaults to 5 m. */
  accuracyAt?: (tMs: number) => number;
  /** [fromMs, toMs] windows with no fixes at all. */
  dropouts?: Array<[number, number]>;
  /** Ground-truth route, contract order [lat, lng]. */
  route?: Array<[number, number]>;
  /** Only set when the truth actually follows `route` (else lateral error is noise). */
  measureLateral?: boolean;
  /** One outlier fix at `tMs`, displaced `offsetM` north (S8/S10). */
  jumpAt?: { tMs: number; offsetM: number };
  /** Slow correlated drift (AR(1)) plus lateral multipath bursts (S11). */
  drift?: {
    tauS: number;
    sigmaM: number;
    bursts?: Array<{ atMs: number; durMs: number; offsetM: number }>;
  };
  /** Riders incl. self, for the group scenarios (self is not simulated twice). */
  crew?: number;
  seed: number;
}

export interface CameraWrite {
  t: number;
  mode: 'easeTo' | 'linearTo' | 'moveTo' | 'flyTo';
  durationMs: number;
  center: [number, number];
  trigger: string;
}

export interface Metrics {
  name: string;
  writes: number;
  overlaps: number;
  followWrites: number;
  minDurationMs: number;
  maxDurationMs: number;
  maxHeadingRate: number;
  p95LateralM: number;
  maxJumpM: number;
  /** G4: metres beyond speed x dt x 1.5 + 3 between consecutive writes (0 = pass). */
  maxJumpExcessM: number;
  /** Along-track error p95 vs the truth (snapping can hide lateral error). */
  alongTrackP95M: number;
  /** Ticks where the drawn point was > 15 m off the route (wrong road / no snap). */
  wrongRoadTicks: number;
  /** Ticks where along-route jumped backwards by > 10 m (late release). */
  lateReleaseTicks: number;
  /** S4: follow writes after the camera settled at rest. */
  restWritesAfterSettle: number;
  /** G9: worst per-frame displayed step between fixes (own + crew). */
  maxCrewStepM: number;
}

const M_PER_DEG_LAT = 111_320;

/** Deterministic RNG (mulberry32). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function meters(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const dNorth = (b.lat - a.lat) * M_PER_DEG_LAT;
  const dEast = (b.lng - a.lng) * M_PER_DEG_LAT * Math.cos((a.lat * Math.PI) / 180);
  return Math.hypot(dNorth, dEast);
}

/** Metres along `path` of the point closest to `p` (null for a short path). */
export function projectAlongM(path: ReadonlyArray<readonly [number, number]>, p: { lat: number; lng: number }): number | null {
  if (path.length < 2) return null;
  const lat0 = p.lat * (Math.PI / 180);
  const px = p.lng * M_PER_DEG_LAT * Math.cos(lat0);
  const py = p.lat * M_PER_DEG_LAT;
  let run = 0;
  let best = { d: Infinity, along: 0 };
  for (let i = 1; i < path.length; i += 1) {
    const ax = path[i - 1][1] * M_PER_DEG_LAT * Math.cos(lat0);
    const ay = path[i - 1][0] * M_PER_DEG_LAT;
    const bx = path[i][1] * M_PER_DEG_LAT * Math.cos(lat0);
    const by = path[i][0] * M_PER_DEG_LAT;
    const dx = bx - ax;
    const dy = by - ay;
    const len = Math.hypot(dx, dy);
    const t = len === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (len * len)));
    const d = Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
    if (d < best.d) best = { d, along: run + t * len };
    run += len;
  }
  return best.along;
}

/** Perpendicular-ish distance from a point to a segment, metres. */
export function offSegmentM(
  p: { lat: number; lng: number },
  a: { lat: number; lng: number },
  b: { lat: number; lng: number },
): number {
  const lat0 = p.lat * (Math.PI / 180);
  const px = p.lng * M_PER_DEG_LAT * Math.cos(lat0);
  const py = p.lat * M_PER_DEG_LAT;
  const ax = a.lng * M_PER_DEG_LAT * Math.cos(lat0);
  const ay = a.lat * M_PER_DEG_LAT;
  const bx = b.lng * M_PER_DEG_LAT * Math.cos(lat0);
  const by = b.lat * M_PER_DEG_LAT;
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/**
 * Correlated drift for S11: AR(1) on both axes (time constant `tauS`, stationary
 * sigma `sigmaM`) plus lateral multipath bursts. Returns a position offset in
 * metres so callers can add it to the truth fix.
 */
export function makeDrift(sc: Scenario, rand: () => number): (tMs: number, dtS: number) => { dLatM: number; dLngM: number } {
  let east = 0;
  let north = 0;
  return (tMs, dtS) => {
    const d = sc.drift;
    if (!d) return { dLatM: 0, dLngM: 0 };
    const a = Math.exp(-Math.max(0.001, dtS) / d.tauS);
    const q = d.sigmaM * Math.sqrt(Math.max(0, 1 - a * a));
    east = a * east + q * gauss(rand);
    north = a * north + q * gauss(rand);
    let burst = 0;
    for (const b of d.bursts ?? []) if (tMs >= b.atMs && tMs < b.atMs + b.durMs) burst += b.offsetM;
    return { dLatM: north, dLngM: east + burst };
  };
}

/** Gaussian noise (Box-Muller) from a deterministic uniform source. */
export function gauss(r: () => number): number {
  const u = Math.max(r(), 1e-9);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r());
}

/** The writes a scenario produces, with overlap flagged (G1). */
export class CameraRecorder {
  readonly writes: CameraWrite[] = [];
  private busyUntil = 0;

  /** True when the write would re-stop an animation still in flight. */
  overlap(t: number): boolean {
    return t < this.busyUntil;
  }

  record(w: CameraWrite): void {
    this.writes.push(w);
    this.busyUntil = w.t + w.durationMs;
  }
}
