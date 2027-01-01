/**
 * Small geometry helpers for the Ride tab and the Plan flow: distance from a point to a path, which hazard
 * clusters sit on a route, the middle of a route, and compacting a road geometry into a flat array that
 * fits in a Firestore document. Distances use an equirectangular projection, accurate to well under a
 * percent over the few-hundred-metre scales involved.
 */
import { isUsableCoord, LatLng } from './mapFit';

const M_PER_DEG = 111_320;

function project(p: LatLng, lat0: number): { x: number; y: number } {
  return { x: p.lng * M_PER_DEG * Math.cos((lat0 * Math.PI) / 180), y: p.lat * M_PER_DEG };
}

/** Metres from `p` to the segment a–b. */
export function distanceToSegmentM(p: LatLng, a: LatLng, b: LatLng): number {
  const lat0 = p.lat;
  const P = project(p, lat0), A = project(a, lat0), B = project(b, lat0);
  const dx = B.x - A.x, dy = B.y - A.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((P.x - A.x) * dx + (P.y - A.y) * dy) / len2));
  return Math.hypot(P.x - (A.x + t * dx), P.y - (A.y + t * dy));
}

/** Metres from `p` to the closest point on the polyline (Infinity for an empty path). */
export function distanceToPathM(p: LatLng, path: LatLng[]): number {
  if (path.length === 0) return Infinity;
  if (path.length === 1) return distanceToSegmentM(p, path[0], path[0]);
  let best = Infinity;
  for (let i = 1; i < path.length; i++) best = Math.min(best, distanceToSegmentM(p, path[i - 1], path[i]));
  return best;
}

/** Reject points whose closest projection lies beyond either end of the route. */
export function isWithinPathEndpoints(p: LatLng, path: LatLng[]): boolean {
  if (path.length < 2) return false;
  let bestDistance = Infinity;
  let bestIndex = 0;
  let bestProjection = 0;
  for (let i = 1; i < path.length; i++) {
    const A = project(path[i - 1], p.lat), B = project(path[i], p.lat), P = project(p, p.lat);
    const dx = B.x - A.x, dy = B.y - A.y;
    const len2 = dx * dx + dy * dy;
    if (!len2) continue;
    const raw = ((P.x - A.x) * dx + (P.y - A.y) * dy) / len2;
    const t = Math.max(0, Math.min(1, raw));
    const d = Math.hypot(P.x - (A.x + t * dx), P.y - (A.y + t * dy));
    if (d < bestDistance) { bestDistance = d; bestIndex = i; bestProjection = raw; }
  }
  return bestDistance < Infinity && !(bestIndex === 1 && bestProjection < 0) && !(bestIndex === path.length - 1 && bestProjection > 1);
}

export interface HazardLike {
  centroid_lat: number;
  centroid_lng: number;
}

/** Hazard clusters within `radiusM` of the route (the server scores a 100 m radius; the map shows a little more). */
export function hazardsNearPath<T extends HazardLike>(path: LatLng[], clusters: T[], radiusM = 150): T[] {
  if (path.length === 0) return [];
  return clusters.filter(
    (c) => isUsableCoord(c.centroid_lat, c.centroid_lng) && distanceToPathM({ lat: c.centroid_lat, lng: c.centroid_lng }, path) <= radiusM,
  );
}

function hav(a: LatLng, b: LatLng): number {
  const lat0 = (a.lat + b.lat) / 2;
  const A = project(a, lat0), B = project(b, lat0);
  return Math.hypot(A.x - B.x, A.y - B.y);
}

/** Length of the polyline in metres. */
export function pathLengthM(path: LatLng[]): number {
  let m = 0;
  for (let i = 1; i < path.length; i++) m += hav(path[i - 1], path[i]);
  return m;
}

/** The point half-way along the polyline (by distance), or null for an empty path. */
export function pathMidpoint(path: LatLng[]): LatLng | null {
  if (path.length === 0) return null;
  if (path.length === 1) return path[0];
  const half = pathLengthM(path) / 2;
  let run = 0;
  for (let i = 1; i < path.length; i++) {
    const seg = hav(path[i - 1], path[i]);
    if (run + seg >= half) {
      const t = seg === 0 ? 0 : (half - run) / seg;
      return { lat: path[i - 1].lat + (path[i].lat - path[i - 1].lat) * t, lng: path[i - 1].lng + (path[i].lng - path[i - 1].lng) * t };
    }
    run += seg;
  }
  return path[path.length - 1];
}

/** [[lat,lng],…] (the routing contract) → points. */
export function pairsToPoints(pairs: number[][]): LatLng[] {
  return pairs.filter((p) => p.length >= 2).map((p) => ({ lat: p[0], lng: p[1] }));
}

/** Points → flat [lat,lng,…], keeping at most `maxPoints` (always the first and last). Firestore forbids nested arrays. */
export function flattenPath(path: LatLng[], maxPoints = 150): number[] {
  const pts = path.filter((p) => isUsableCoord(p.lat, p.lng));
  if (pts.length === 0) return [];
  const n = Math.min(maxPoints, pts.length);
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const p = pts[n === 1 ? 0 : Math.round((i * (pts.length - 1)) / (n - 1))];
    out.push(Math.round(p.lat * 1e5) / 1e5, Math.round(p.lng * 1e5) / 1e5);
  }
  return out;
}

export function unflattenPath(flat: unknown): LatLng[] {
  if (!Array.isArray(flat)) return [];
  const out: LatLng[] = [];
  for (let i = 0; i + 1 < flat.length; i += 2) {
    const lat = Number(flat[i]), lng = Number(flat[i + 1]);
    if (isUsableCoord(lat, lng)) out.push({ lat, lng });
  }
  return out;
}

/** Kilometres along the polyline to the point of it closest to `p` (null for fewer than two path points). */
export function distanceAlongPathKm(path: LatLng[], p: LatLng): number | null {
  if (path.length < 2) return null;
  let bestD = Infinity;
  let bestAlong = 0;
  let run = 0;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], b = path[i];
    const seg = hav(a, b);
    const d = distanceToSegmentM(p, a, b);
    if (d < bestD) {
      bestD = d;
      const lat0 = p.lat;
      const A = project(a, lat0), B = project(b, lat0), P = project(p, lat0);
      const dx = B.x - A.x, dy = B.y - A.y;
      const len2 = dx * dx + dy * dy;
      const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((P.x - A.x) * dx + (P.y - A.y) * dy) / len2));
      bestAlong = run + seg * t;
    }
    run += seg;
  }
  return bestAlong / 1000;
}

/** Spatial index of the full, unsimplified route. Bounding boxes only prune
 * segments that cannot be the closest; route geometry is never discarded. */
export function createPathIndex(path: LatLng[]) {
  type Node = { start: number; end: number; minLat: number; maxLat: number; minLng: number; maxLng: number; left?: Node; right?: Node };
  const cumulative = [0];
  for (let i = 1; i < path.length; i++) cumulative.push(cumulative[i - 1] + hav(path[i - 1], path[i]));
  const build = (start: number, end: number): Node => {
    if (end - start > 16) {
      const mid = Math.floor((start + end) / 2);
      const left = build(start, mid), right = build(mid, end);
      return { start, end, minLat: Math.min(left.minLat, right.minLat), maxLat: Math.max(left.maxLat, right.maxLat), minLng: Math.min(left.minLng, right.minLng), maxLng: Math.max(left.maxLng, right.maxLng), left, right };
    }
    let minLat = Infinity, maxLat = -Infinity, minLng = Infinity, maxLng = -Infinity;
    for (let i = start; i <= end; i++) {
      minLat = Math.min(minLat, path[i].lat); maxLat = Math.max(maxLat, path[i].lat);
      minLng = Math.min(minLng, path[i].lng); maxLng = Math.max(maxLng, path[i].lng);
    }
    return { start, end, minLat, maxLat, minLng, maxLng };
  };
  const root = path.length >= 2 ? build(0, path.length - 1) : null;
  return {
    nearest(p: LatLng): { index: number; alongM: number; offM: number } | null {
      if (!root) return null;
      let best = Infinity, bestIndex = -1, bestAlong = 0;
      const latScale = M_PER_DEG;
      const lngScale = Math.abs(M_PER_DEG * Math.cos((p.lat * Math.PI) / 180));
      const bound = (n: Node) => Math.hypot(Math.max(n.minLat - p.lat, 0, p.lat - n.maxLat) * latScale, Math.max(n.minLng - p.lng, 0, p.lng - n.maxLng) * lngScale);
      const visit = (n: Node): void => {
        if (bound(n) > best + 1e-6) return;
        if (n.left && n.right) {
          const first = bound(n.left) <= bound(n.right) ? n.left : n.right;
          visit(first); visit(first === n.left ? n.right : n.left);
          return;
        }
        for (let i = n.start; i < n.end; i++) {
          const a = path[i], b = path[i + 1];
          const d = distanceToSegmentM(p, a, b);
          if (d < best || (d === best && i < bestIndex)) {
            best = d; bestIndex = i;
            const A = project(a, p.lat), B = project(b, p.lat), P = project(p, p.lat);
            const dx = B.x - A.x, dy = B.y - A.y, len2 = dx * dx + dy * dy;
            const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((P.x - A.x) * dx + (P.y - A.y) * dy) / len2));
            bestAlong = cumulative[i] + (cumulative[i + 1] - cumulative[i]) * t;
          }
        }
      };
      visit(root);
      return bestIndex < 0 ? null : { index: bestIndex, alongM: bestAlong, offM: best };
    },
  };
}

// Route arrays are immutable and replaced on reroute. Share the prepared index
// between navigation consumers, and let old routes be collected normally.
const preparedRouteCache = new WeakMap<ReadonlyArray<readonly number[]>, { path: LatLng[]; index: ReturnType<typeof createPathIndex>; totalKm: number }>();
export function preparedRoute(pairs: ReadonlyArray<readonly number[]>) {
  const cached = preparedRouteCache.get(pairs);
  if (cached) return cached;
  const path = pairs.filter((p) => p.length >= 2).map((p) => ({ lat: p[0], lng: p[1] }));
  const prepared = { path, index: createPathIndex(path), totalKm: pathLengthM(path) / 1000 };
  preparedRouteCache.set(pairs, prepared);
  return prepared;
}
