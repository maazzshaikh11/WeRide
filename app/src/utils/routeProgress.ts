/**
 * Remaining-route progress from the rider's live position. Pure functions (every
 * input is a parameter) so they are unit-testable.
 *
 * Used by the Live map, the speed cluster and the route sheet: "KM/MIN LEFT"
 * must shrink as the rider moves. Showing the planned totals instead is the
 * 323-km-on-a-30-km-ride class of bug: a stale or foreign route object looks
 * real but never changes.
 */
import { distanceAlongPathKm, pairsToPoints, pathLengthM } from './routeGeo';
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
): RouteProgress | null {
  if (!pathPairs || !pos) return null;
  const path = pairsToPoints(pathPairs);
  if (path.length < 2) return null;
  const totalKm = pathLengthM(path) / 1000;
  if (!(totalKm > 0)) return null;
  const along = distanceAlongPathKm(path, pos);
  const coveredKm = along == null || !Number.isFinite(along) ? 0 : Math.max(0, Math.min(totalKm, along));
  const remainingKm = Math.max(0, totalKm - coveredKm);
  const remainingMin =
    etaMinutesTotal != null && Number.isFinite(etaMinutesTotal) && etaMinutesTotal > 0
      ? Math.max(0, (remainingKm / totalKm) * etaMinutesTotal)
      : null;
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
}

const TURN_NOW_M = 30;

/**
 * The up-coming maneuver (turn-by-turn): the first step whose maneuver point is
 * still ahead of the rider along the route. Null when there are no steps
 * (degraded route), no position, or every maneuver is behind — callers then
 * show no prompt, never a made-up one.
 */
export function nextTurn(
  pathPairs: number[][] | null | undefined,
  pos: { lat: number; lng: number } | null | undefined,
  steps: readonly TurnStep[] | null | undefined,
): TurnGuide | null {
  if (!pathPairs || pathPairs.length < 2 || !pos || !steps || steps.length === 0) return null;
  const path = pairsToPoints(pathPairs);
  const coveredKm = distanceAlongPathKm(path, pos);
  if (coveredKm == null) return null;
  const coveredM = coveredKm * 1000;

  let best: TurnGuide | null = null;
  for (const s of steps) {
    if (s.maneuverType === 'depart') continue; // the ride already started
    const alongKm = distanceAlongPathKm(path, { lat: s.lat, lng: s.lng });
    if (alongKm == null) continue;
    const alongM = alongKm * 1000;
    if (alongM + TURN_NOW_M <= coveredM) continue; // already behind
    const candidate: TurnGuide = {
      step: s,
      distanceM: Math.max(0, alongM - coveredM),
      alongM,
      now: alongM - coveredM <= TURN_NOW_M,
    };
    if (!best || alongM < best.alongM) best = candidate;
  }
  return best;
}

/** "in 250 m" / "in 2.4 km" / "now" — the turn banner's distance chip. */
export function formatTurnDistance(m: number): string {
  if (m <= TURN_NOW_M) return 'now';
  if (m < 1000) return `in ${Math.round(m / 10) * 10} m`;
  return `in ${(m / 1000).toFixed(1)} km`;
}
