/**
 * Remaining-route progress from the rider's live position. Pure functions (every
 * input is a parameter) so they are unit-testable.
 *
 * Used by the Live map, the speed cluster and the route sheet: "KM/MIN LEFT"
 * must shrink as the rider moves. Showing the planned totals instead is the
 * 323-km-on-a-30-km-ride class of bug: a stale or foreign route object looks
 * real but never changes.
 */
import { distanceAlongPathKm, distanceToSegmentM, distanceToPathM, pairsToPoints, pathLengthM } from './routeGeo';
import type { LatLng } from './mapFit';
import type { TurnStep } from '../models/routeResponse';

export interface RouteProgress {
  /** km already covered along the path (0 when unknown/off-route). */
  coveredKm: number;
  /** km still to ride along the path. */
  remainingKm: number;
  /** full path length, km. */
  totalKm: number;
  /** ETA scaled by the remaining share; null when the route carries no ETA. */
  remainingMin: number | null;
}

// Route responses replace their path array on reroute. Reuse the immutable
// geometry across GPS updates, as the turn-guide cache below already does.
const progressPathCache = new WeakMap<number[][], { path: LatLng[]; totalKm: number }>();

function progressPath(pathPairs: number[][]): { path: LatLng[]; totalKm: number } {
  const cached = progressPathCache.get(pathPairs);
  if (cached) return cached;
  const path = pairsToPoints(pathPairs);
  const prepared = { path, totalKm: pathLengthM(path) / 1000 };
  progressPathCache.set(pathPairs, prepared);
  return prepared;
}

/**
 * Progress along a contract-order [[lat,lng],…] path from `pos`. Returns null
 * when there is no usable path or no position — callers show dashes, never a
 * made-up number.
 */
/**
 * True when the geometry is the routing server's degraded straight-line
 * fallback (exactly [origin, destination]) rather than a Mapbox road route.
 * The numbers are real math on the endpoints, but callers must present them
 * as estimates — never as road distances/ETAs.
 *
 * Accepts contract-order [[lat,lng],…] pairs (routeStore) and compacted
 * {lat,lng} arrays (saved route_stats.path) alike: only the count matters.
 */
export function isStraightLineEstimate(
  path: readonly unknown[] | null | undefined,
): boolean {
  // Exactly two points is the degraded signature ([origin, destination]).
  // Shorter paths are not routes at all — callers show dashes for those.
  return !!path && path.length === 2;
}

export function routeProgress(
  pathPairs: number[][] | null | undefined,
  pos: { lat: number; lng: number } | null | undefined,
  etaMinutesTotal: number | null | undefined,
  steps?: readonly TurnStep[] | null,
): RouteProgress | null {
  if (!pathPairs || !pos) return null;
  const { path, totalKm } = progressPath(pathPairs);
  if (path.length < 2) return null;
  if (!(totalKm > 0)) return null;
  const along = distanceAlongPathKm(path, pos);
  const coveredKm = along == null || !Number.isFinite(along) ? 0 : Math.max(0, Math.min(totalKm, along));
  const remainingKm = Math.max(0, totalKm - coveredKm);
  // B1: prefer the SERVER's per-step drive times for the part still ahead. The
  // proportional share assumes uniform speed across the whole route, which is
  // wrong the moment the tall end of the route is a fast road.
  const proportional =
    etaMinutesTotal != null && Number.isFinite(etaMinutesTotal) && etaMinutesTotal > 0
      ? Math.max(0, (remainingKm / totalKm) * etaMinutesTotal)
      : null;
  const remainingMin = remainingMinutesFromSteps(steps, coveredKm * 1000, proportional);
  return { coveredKm, remainingKm, totalKm, remainingMin };
}

// ---------------------------------------------------------------- turn-by-turn

export interface TurnGuide {
  /** The next maneuver the rider has not yet reached. */
  step: TurnStep;
  /** Distance from the rider to that maneuver, metres (>= 0). */
  distanceM: number;
  /** True within ~30 m of the maneuver: "turn now". */
  now: boolean;
  /** Cumulative metres from the route start to the maneuver point. */
  alongM: number;
  /**
   * The turn's angle in the DRAWN route: the signed change of direction at the
   * maneuver point (positive = right, negative = left, 0 = straight). This is
   * geometry, not a text field — the provider's maneuver string cannot say
   * "right" reliably, and only the geometry matches the line on screen.
   */
  angleDeg: number | null;
}

const TURN_NOW_M = 30;
type PreparedTurn = { step: TurnStep; alongM: number; angleDeg: number | null; incoming: number | null; outgoing: number | null };
const turnCache = new WeakMap<number[][], WeakMap<readonly TurnStep[], { path: LatLng[]; turns: PreparedTurn[] }>>();

/** Maneuver geometry changes only when the route or its steps change, not per GPS fix. */
function prepareTurns(pathPairs: number[][], steps: readonly TurnStep[]): { path: LatLng[]; turns: PreparedTurn[] } {
  let bySteps = turnCache.get(pathPairs);
  if (!bySteps) { bySteps = new WeakMap(); turnCache.set(pathPairs, bySteps); }
  const cached = bySteps.get(steps);
  if (cached) return cached;
  const path = pairsToPoints(pathPairs);
  const turns: PreparedTurn[] = [];
  for (const step of steps) {
    if (step.maneuverType === 'depart') continue;
    const alongKm = distanceAlongPathKm(path, { lat: step.lat, lng: step.lng });
    if (alongKm == null) continue;
    const angleDeg = turnAngleAt(path, { lat: step.lat, lng: step.lng });
    const joint = angleDeg == null ? -1 : nearestSegment(path, { lat: step.lat, lng: step.lng }) + 1;
    const valid = joint >= 1 && joint <= path.length - 2;
    turns.push({ step, alongM: alongKm * 1000, angleDeg, incoming: valid ? bearingOf(path[joint - 1], path[joint]) : null, outgoing: valid ? bearingOf(path[joint], path[joint + 1]) : null });
  }
  const prepared = { path, turns };
  bySteps.set(steps, prepared);
  return prepared;
}

/** The icon a turn angle deserves. Pure data so it can be unit-tested. */
export type TurnIcon = 'aleft' | 'aright' | 'aup' | 'auturn';

/** Angles under this are "straight on"; over this it is a u-turn. */
const TURN_STRAIGHT_DEG = 20;
const TURN_UTURN_DEG = 150;

/** The arrow for a signed turn angle (positive = right). */
export function turnIconForAngle(angleDeg: number): TurnIcon {
  const a = Math.abs(angleDeg);
  if (a >= TURN_UTURN_DEG) return 'auturn';
  if (a < TURN_STRAIGHT_DEG) return 'aup';
  return angleDeg > 0 ? 'aright' : 'aleft';
}

/** The bearing (degrees clockwise from north) of the path direction at `index`. */
function bearingOf(a: LatLng, b: LatLng): number {
  const lat0 = (a.lat + b.lat) / 2;
  const toXY = (p: LatLng) => {
    const x = (p.lng - a.lng) * Math.cos((lat0 * Math.PI) / 180);
    const y = p.lat - a.lat;
    return { x, y };
  };
  const A = toXY(a);
  const B = toXY(b);
  const dx = B.x - A.x;
  const dy = B.y - A.y;
  if (dx === 0 && dy === 0) return 0;
  const deg = (Math.atan2(dx, dy) * 180) / Math.PI; // clockwise from north
  return (deg + 360) % 360;
}

/** The index of the path segment closest to `p` (0 = the first segment). */
function nearestSegment(path: LatLng[], p: LatLng): number {
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < path.length - 1; i++) {
    const d = distanceToSegmentM(p, path[i], path[i + 1]);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

/**
 * The signed turn angle at the point of `path` nearest to `p`: the change of
 * direction there (positive = right, negative = left, 0 = straight).
 *
 * This is how a navigation app decides the arrow — from the geometry of the
 * line the rider actually sees, not from a provider's text.
 */
export function turnAngleAt(path: LatLng[] | null | undefined, p: { lat: number; lng: number } | null | undefined): number | null {
  if (!path || path.length < 3 || !p) return null;
  const i = nearestSegment(path, p);
  // The maneuver sits at the joint between the incoming and the outgoing segment.
  // The joint needs BOTH neighbours: the last joint of the path has no outgoing
  // segment, and reading it would run off the end of the array.
  const joint = i + 1;
  if (joint < 1 || joint > path.length - 2) return null;
  const incoming = bearingOf(path[joint - 1], path[joint]);
  const outgoing = bearingOf(path[joint], path[joint + 1]);
  let delta = outgoing - incoming;
  while (delta > 180) delta -= 360;
  while (delta < -180) delta += 360;
  return delta;
}

/**
 * The up-coming maneuver (turn-by-turn): the first step whose maneuver point is
 * still ahead of the rider along the route. Null when there are no steps
 * (degraded route), no position, or every maneuver is behind — callers then
 * show no prompt, never a made-up one.
 *
 * `headingDeg` (the rider's current heading) is used to drop a step that does not
 * belong to the ride: one whose approach direction contradicts where the rider
 * is pointing, or one the rider has already taken (their heading now matches
 * the step's exit). Without it a rider on a parallel road can be shown an old
 * turn — the "it says turn left when I have to turn right" bug.
 */
export function nextTurn(
  pathPairs: number[][] | null | undefined,
  pos: { lat: number; lng: number } | null | undefined,
  steps: readonly TurnStep[] | null | undefined,
  headingDeg?: number | null,
): TurnGuide | null {
  if (!pathPairs || pathPairs.length < 2 || !pos || !steps || steps.length === 0) return null;
  const { path, turns } = prepareTurns(pathPairs, steps);
  const coveredKm = distanceAlongPathKm(path, pos);
  if (coveredKm == null) return null;
  const coveredM = coveredKm * 1000;
  const heading = headingDeg != null && Number.isFinite(headingDeg) ? ((headingDeg % 360) + 360) % 360 : null;

  let best: TurnGuide | null = null;
  for (const turn of turns) {
    const { step: s, alongM, angleDeg, incoming, outgoing } = turn;
    if (alongM + TURN_NOW_M <= coveredM) continue; // already behind

    // Geometry of the turn in the drawn route.
    if (heading != null && angleDeg != null) {
      if (incoming != null && outgoing != null) {
        const toIncoming = Math.abs(angleBetween(heading, incoming));
        const toOutgoing = Math.abs(angleBetween(heading, outgoing));
        // The rider is not heading towards this maneuver's approach → it is another branch.
        if (toIncoming > 100) continue;
        // The rider is already heading where this maneuver leads → they have taken it.
        if (toOutgoing < 45) continue;
      }
    }

    const candidate: TurnGuide = {
      step: s,
      distanceM: Math.max(0, alongM - coveredM),
      alongM,
      now: alongM - coveredM <= TURN_NOW_M,
      angleDeg,
    };
    if (!best || alongM < best.alongM) best = candidate;
  }
  return best;
}

/** The signed difference between two bearings, in (-180, 180]. */
function angleBetween(a: number, b: number): number {
  let delta = a - b;
  while (delta > 180) delta -= 360;
  while (delta < -180) delta += 360;
  return delta;
}

/** "in 250 m" / "in 2.4 km" / "now" — the turn banner's distance chip. */
export function formatTurnDistance(m: number): string {
  if (m <= TURN_NOW_M) return 'now';
  if (m < 1000) return `in ${Math.round(m / 10) * 10} m`;
  return `in ${(m / 1000).toFixed(1)} km`;
}


// ---------------------------------------------------------------- off-route

/** Further than this from the drawn route counts as "off the road". */
export const OFF_ROUTE_THRESHOLD_M = 30;

/**
 * B1: the off-route threshold belongs to the rider's speed and fix quality, not
 * to a constant. At 30 m/s a 30 m deviation is one second of riding; with a 20 m
 * fix a 30 m threshold is inside the noise. max(30, 2 x accuracy, 2.5 x speed).
 */
export function offRouteThresholdM(speedMps: number, accuracyM = 0): number {
  const v = Number.isFinite(speedMps) ? Math.max(0, speedMps) : 0;
  const acc = Number.isFinite(accuracyM) ? Math.max(0, accuracyM) : 0;
  return Math.max(OFF_ROUTE_THRESHOLD_M, 2 * acc, 2.5 * v);
}

/**
 * B1: remaining time from the SERVER's step drive times, prorating the step the
 * rider is currently inside. Null-safe: falls back to `fallbackMin` when the
 * route carries no steps (the straight-line estimator, old routes).
 */
export function remainingMinutesFromSteps(
  steps: readonly TurnStep[] | null | undefined,
  alongM: number,
  fallbackMin: number | null,
): number | null {
  if (!steps || steps.length === 0) return fallbackMin;
  let accM = 0;
  let seconds = 0;
  const at = Number.isFinite(alongM) ? Math.max(0, alongM) : 0;
  for (const step of steps) {
    const start = accM;
    const end = accM + Math.max(0, step.distance || 0);
    accM = end;
    if (end <= at) continue;
    const remainingInStep = start < at ? end - at : end - start;
    const share = step.distance > 0 ? remainingInStep / step.distance : 1;
    seconds += Math.max(0, step.driveTime || 0) * share;
  }
  if (seconds <= 0) return fallbackMin;
  return seconds / 60;
}

/** The rider must stay off the road this long before we re-route (a wrong lane is not a detour). */
export const OFF_ROUTE_HOLD_MS = 5000;

/**
 * How far the rider is from the drawn route, in metres. Null when there is no
 * route to compare against.
 */
export function deviationFromPath(
  pathPairs: number[][] | null | undefined,
  pos: { lat: number; lng: number } | null | undefined,
): number | null {
  if (!pathPairs || pathPairs.length < 2 || !pos) return null;
  const path = pairsToPoints(pathPairs);
  if (path.length < 2) return null;
  return distanceToPathM(pos, path);
}

export interface OffRouteWatcher {
  /**
   * True once the rider has been off the drawn route for the whole hold window.
   * False while they are on it (and while the deviation is still a blip).
   */
  update(pathPairs: number[][] | null | undefined, pos: { lat: number; lng: number } | null | undefined, nowMs?: number, overrideThresholdM?: number): boolean;
  /** Forget the current deviation streak (a new route starts a new judgement). */
  reset(): void;
}

/**
 * The off-route policy: a navigation app re-routes when the rider LEAVES the
 * road, not every time they move. This watcher says "off the road" only after
 * the deviation has been sustained, so a wrong lane, a GPS jump or a tunnel does
 * not send the ride back to the routing server.
 */
export function createOffRouteWatcher(
  opts: { thresholdM?: number; holdMs?: number } = {},
): OffRouteWatcher {
  const thresholdM = opts.thresholdM ?? OFF_ROUTE_THRESHOLD_M;
  const holdMs = opts.holdMs ?? OFF_ROUTE_HOLD_MS;
  let offSince: number | null = null;

  return {
    update(pathPairs, pos, nowMs: number = Date.now(), overrideThresholdM?: number): boolean {
      const deviation = deviationFromPath(pathPairs, pos);
      if (deviation == null) {
        offSince = null;
        return false;
      }
      const threshold = overrideThresholdM ?? thresholdM;
      if (deviation <= threshold) {
        offSince = null;
        return false;
      }
      if (offSince == null) offSince = nowMs;
      return nowMs - offSince >= holdMs;
    },
    reset(): void {
      offSince = null;
    },
  };
}
