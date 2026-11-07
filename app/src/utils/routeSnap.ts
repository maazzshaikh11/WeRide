/**
 * Snap a position onto the active route, for the position we PUBLISH to the crew.
 *
 * Why this exists: the map snaps the rider's own dot locally (nav pipeline), but
 * the crew receives the raw filtered fix — so everybody else saw "you" beside the
 * line while you saw yourself on it. Published positions are snapped with the same
 * association rule the map uses: only within clamp(2.5 x accuracy, 10, 35) m, so a
 * genuine departure is still published as the truth.
 */
import type { LatLng } from './mapFit';

const M_PER_DEG_LAT = 111_320;

export interface RouteSnap {
  lat: number;
  lng: number;
  /** Distance from the input to the snapped point, metres. */
  offsetM: number;
}

/** Association radius for a fix, metres (same rule as the map's snap). */
export function snapRadiusM(accuracyM: number | null | undefined): number {
  const acc = Number.isFinite(accuracyM) ? Math.max(0, Number(accuracyM)) : 5;
  return Math.min(35, Math.max(10, 2.5 * acc));
}

const xy = (p: LatLng, o: LatLng): { x: number; y: number } => ({
  x: (p.lng - o.lng) * M_PER_DEG_LAT * Math.cos((o.lat * Math.PI) / 180),
  y: (p.lat - o.lat) * M_PER_DEG_LAT,
});

/**
 * Nearest point on the polyline, or null when there is no usable path or the
 * fix is further away than the association radius.
 */
export function snapToRoute(
  path: ReadonlyArray<readonly [number, number]> | null | undefined,
  pos: LatLng,
  accuracyM?: number | null,
): RouteSnap | null {
  if (!path || path.length < 2) return null;
  if (!Number.isFinite(pos?.lat) || !Number.isFinite(pos?.lng)) return null;
  const radius = snapRadiusM(accuracyM);
  let best: RouteSnap | null = null;
  for (let i = 1; i < path.length; i += 1) {
    const a: LatLng = { lat: path[i - 1][0], lng: path[i - 1][1] };
    const b: LatLng = { lat: path[i][0], lng: path[i][1] };
    // Local tangent plane at the segment start (metres).
    const B = { x: (b.lng - a.lng) * M_PER_DEG_LAT * Math.cos((a.lat * Math.PI) / 180), y: (b.lat - a.lat) * M_PER_DEG_LAT };
    const P = xy(pos, a);
    const len2 = B.x * B.x + B.y * B.y;
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, (P.x * B.x + P.y * B.y) / len2));
    const qx = t * B.x;
    const qy = t * B.y;
    const offsetM = Math.hypot(P.x - qx, P.y - qy);
    if (best === null || offsetM < best.offsetM) {
      best = {
        lat: a.lat + (b.lat - a.lat) * t,
        lng: a.lng + (b.lng - a.lng) * t,
        offsetM,
      };
    }
  }
  if (!best || best.offsetM > radius) return null;
  return best;
}
