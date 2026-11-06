/**
 * GPS-loss handling (M2.4 hooks, wired in M7): dead-reckon along the route for at
 * most DEADRECKON_MAX_MS, flag "GPS weak" after GPS_WEAK_AFTER_MS, then freeze.
 */
import { T } from '../mapTuning';
import { LatLng, RoutePath } from './navPipeline';

const M_PER_DEG_LAT = 111_320;

export interface LastKnown {
  pos: LatLng;
  heading: number;
  speedMps: number;
  /** Monotonic time of the last real fix. */
  atMs: number;
  /** Route distance when the fix was last on route, or -1. */
  alongM: number;
}

export function gpsWeak(lastAtMs: number, nowMs: number): boolean {
  return nowMs - lastAtMs > T.GPS_WEAK_AFTER_MS;
}

/**
 * Where to draw the puck while there is no fix: along the route when it was on
 * route, else along the last heading. Null once DEADRECKON_MAX_MS has passed —
 * the caller then freezes the last position (never invents a newer one).
 */
export function deadReckon(last: LastKnown, nowMs: number, route?: RoutePath | null): LatLng | null {
  const age = nowMs - last.atMs;
  if (age <= 0 || age > T.DEADRECKON_MAX_MS) return null;

  const dt = age / 1000;
  const distance = last.speedMps * dt;
  // Never outrun the prediction cap: a stale heading must not fling the puck.
  const capped = Math.min(distance, T.PRED_MAX_M * 4);

  if (route && last.alongM >= 0) {
    const point = alongRoute(route, routeCum(route), last.alongM + capped);
    if (point) return point;
  }

  const rad = (last.heading * Math.PI) / 180;
  return {
    lat: last.pos.lat + (capped * Math.cos(rad)) / M_PER_DEG_LAT,
    lng: last.pos.lng + (capped * Math.sin(rad)) / (M_PER_DEG_LAT * Math.cos((last.pos.lat * Math.PI) / 180)),
  };
}

function routeCum(path: RoutePath): number[] {
  const cum = [0];
  for (let i = 1; i < path.length; i += 1) {
    const a = { lat: path[i - 1][0], lng: path[i - 1][1] };
    const b = { lat: path[i][0], lng: path[i][1] };
    const lat0 = ((a.lat + b.lat) / 2) * (Math.PI / 180);
    const dx = (b.lng - a.lng) * M_PER_DEG_LAT * Math.cos(lat0);
    const dy = (b.lat - a.lat) * M_PER_DEG_LAT;
    cum.push(cum[i - 1] + Math.hypot(dx, dy));
  }
  return cum;
}

function alongRoute(path: RoutePath, cum: number[], alongM: number): LatLng | null {
  if (path.length < 2) return null;
  const a = Math.max(0, Math.min(alongM, cum[cum.length - 1]));
  for (let i = 1; i < path.length; i += 1) {
    if (cum[i] >= a || i === path.length - 1) {
      const seg = cum[i] - cum[i - 1];
      const t = seg === 0 ? 0 : (a - cum[i - 1]) / seg;
      return {
        lat: path[i - 1][0] + (path[i][0] - path[i - 1][0]) * t,
        lng: path[i - 1][1] + (path[i][1] - path[i - 1][1]) * t,
      };
    }
  }
  return null;
}
