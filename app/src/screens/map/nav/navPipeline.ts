/**
 * Navigation pipeline (M2.1, spec 4.2/D5/D6): pure, no React, no map.
 *
 *   raw EKF fix -> snap to the active route (windowed) -> heading (gated,
 *   route-aware, circular low-pass + rate limit) -> one-tick prediction
 *
 * Everything here is a function of its inputs; the screen owns the wiring.
 */
import { T } from '../mapTuning';

export interface LatLng {
  lat: number;
  lng: number;
}

/** Route in contract order: [lat, lng]. */
export type RoutePath = ReadonlyArray<readonly [number, number]>;

export interface NavFix {
  lat: number;
  lng: number;
  speed: number;
  heading: number;
}

export interface NavState {
  /** Where the puck should be drawn (snapped when on route). */
  lat: number;
  lng: number;
  /** Smoothed, gated heading (degrees, 0 = north). */
  heading: number;
  /** Metres along the route (>= 0), -1 when off route. */
  alongM: number;
  onRoute: boolean;
  /** True while the heading is frozen (speed below the hold-in threshold). */
  headingHeld: boolean;
  /** One-tick-ahead target, or null when the rider is (nearly) stopped. */
  predicted: LatLng | null;
}

const M_PER_DEG_LAT = 111_320;
const wrap180 = (d: number): number => {
  let x = ((d + 180) % 360 + 360) % 360 - 180;
  if (x === -180) x = 180;
  return x;
};
const wrap360 = (d: number): number => ((d % 360) + 360) % 360;

function toXY(p: LatLng, lat0: number): { x: number; y: number } {
  return { x: p.lng * M_PER_DEG_LAT * Math.cos((lat0 * Math.PI) / 180), y: p.lat * M_PER_DEG_LAT };
}

function bearingOf(a: LatLng, b: LatLng): number {
  const lat0 = ((a.lat + b.lat) / 2) * (Math.PI / 180);
  const dx = (b.lng - a.lng) * M_PER_DEG_LAT * Math.cos(lat0);
  const dy = (b.lat - a.lat) * M_PER_DEG_LAT;
  return wrap360((Math.atan2(dx, dy) * 180) / Math.PI);
}

interface Projection {
  alongM: number;
  offM: number;
  point: LatLng;
  segment: number;
}

/** Nearest point on the polyline section whose along-distance is inside [from, to]. */
function projectWindow(path: RoutePath, cum: number[], p: LatLng, from: number, to: number): Projection | null {
  let best: Projection | null = null;
  for (let i = 1; i < path.length; i += 1) {
    const segStart = cum[i - 1];
    const segLen = cum[i] - segStart;
    if (segStart + segLen < from || segStart > to) continue;
    const a = { lat: path[i - 1][0], lng: path[i - 1][1] };
    const b = { lat: path[i][0], lng: path[i][1] };
    const lat0 = p.lat;
    const A = toXY(a, lat0);
    const B = toXY(b, lat0);
    const P = toXY(p, lat0);
    const dx = B.x - A.x;
    const dy = B.y - A.y;
    const len2 = dx * dx + dy * dy;
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((P.x - A.x) * dx + (P.y - A.y) * dy) / len2));
    const off = Math.hypot(P.x - (A.x + t * dx), P.y - (A.y + t * dy));
    const along = segStart + t * segLen;
    // The window is an along-route range, not a segment filter: a 600 m outlier
    // must not ride the same segment into a far-away projection.
    if (along < from || along > to) continue;
    if (!best || off < best.offM) {
      best = {
        alongM: along,
        offM: off,
        point: { lat: a.lat + (b.lat - a.lat) * t, lng: a.lng + (b.lng - a.lng) * t },
        segment: i,
      };
    }
  }
  return best;
}

function cumDistances(path: RoutePath): number[] {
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

/** Bearing of the route `lookaheadM` ahead of `alongM`. */
function routeBearing(path: RoutePath, cum: number[], alongM: number): number | null {
  const target = alongM + T.ROUTE_BEARING_LOOKAHEAD_M;
  for (let i = 1; i < path.length; i += 1) {
    if (cum[i] >= target || i === path.length - 1) {
      return bearingOf({ lat: path[i - 1][0], lng: path[i - 1][1] }, { lat: path[i][0], lng: path[i][1] });
    }
  }
  return null;
}

export class NavPipeline {
  private along = -1;
  private heading: number | null = null;
  private held = true;
  private lastSpeed = 0;
  private lastAt = 0;

  /** One fix in, one display state out. `now` is monotonic ms. */
  update(fix: NavFix, route: RoutePath | null, now: number): NavState {
    const dt = this.lastAt ? Math.max(0.001, (now - this.lastAt) / 1000) : 1;
    this.lastAt = now;

    let point: LatLng = { lat: fix.lat, lng: fix.lng };
    let onRoute = false;

    if (route && route.length >= 2) {
      const cum = cumDistances(route);
      const fwd = Math.max(T.SNAP_FWD_MIN_M, fix.speed * T.SNAP_FWD_SPEED_S);
      const from = this.along >= 0 ? Math.max(0, this.along - T.SNAP_BACK_WINDOW_M) : 0;
      const to = this.along >= 0 ? this.along + fwd : Number.POSITIVE_INFINITY;
      const proj = projectWindow(route, cum, fix, from, to);
      if (proj && proj.offM <= T.SNAP_MAX_DIST_M) {
        onRoute = true;
        this.along = proj.alongM;
        point = proj.point;
      } else if (proj && this.along < 0) {
        // First fix: accept the windowless projection if it is close enough.
        this.along = -1;
      } else {
        this.along = -1;
      }
    } else {
      this.along = -1;
    }

    // Heading gate with hysteresis: hold below 1.5 m/s, release above 2.5 m/s.
    if (fix.speed < T.HEADING_HOLD_IN_MPS) this.held = true;
    else if (fix.speed > T.HEADING_HOLD_OUT_MPS) this.held = false;

    // Heading chain (M2.5): route bearing when ON route (the road is the most
    // reliable source), else the GPS course once moving, else hold the last value.
    const routeHeading = onRoute && route ? routeBearing(route, cumDistances(route), this.along) : null;
    const gpsCourseUsable = fix.speed >= T.HEADING_HOLD_IN_MPS && Number.isFinite(fix.heading);
    const source = routeHeading ?? (gpsCourseUsable ? fix.heading : this.heading ?? fix.heading);
    if (this.heading == null) this.heading = wrap360(source);
    else if (!this.held) {
      const k = dt / (T.HEADING_TAU_CAM_S + dt); // circular low-pass
      let delta = wrap180(source - this.heading) * k;
      const maxRate = T.HEADING_MAX_RATE_DPS * dt;
      delta = Math.max(-maxRate, Math.min(maxRate, delta));
      this.heading = wrap360(this.heading + delta);
    }

    // Prediction: stop adding it when the rider is slow or decelerating hard.
    const accel = (fix.speed - this.lastSpeed) / dt;
    this.lastSpeed = fix.speed;
    let predicted: LatLng | null = null;
    if (fix.speed >= T.PRED_MIN_SPEED_MPS && accel >= T.PRED_DECEL_CUTOFF) {
      const d = Math.min(fix.speed * dt * T.PRED_FACTOR, T.PRED_MAX_M);
      if (onRoute && route) {
        predicted = alongPoint(route, cumDistances(route), this.along + d);
      } else {
        const rad = (this.heading * Math.PI) / 180;
        predicted = {
          lat: point.lat + (d * Math.cos(rad)) / M_PER_DEG_LAT,
          lng: point.lng + (d * Math.sin(rad)) / (M_PER_DEG_LAT * Math.cos((point.lat * Math.PI) / 180)),
        };
      }
    }

    return {
      lat: point.lat,
      lng: point.lng,
      heading: this.heading,
      alongM: onRoute ? this.along : -1,
      onRoute,
      headingHeld: this.held,
      predicted,
    };
  }
}

/** The point at `alongM` on the route, or null. */
export function alongPoint(path: RoutePath, cum: number[], alongM: number): LatLng | null {
  if (path.length < 2) return null;
  const a = Math.max(0, Math.min(alongM, cum[cum.length - 1]));
  for (let i = 1; i < path.length; i += 1) {
    if (cum[i] >= a || i === path.length - 1) {
      const segLen = cum[i] - cum[i - 1];
      const t = segLen === 0 ? 0 : (a - cum[i - 1]) / segLen;
      return {
        lat: path[i - 1][0] + (path[i][0] - path[i - 1][0]) * t,
        lng: path[i - 1][1] + (path[i][1] - path[i - 1][1]) * t,
      };
    }
  }
  return null;
}

export function cumOf(path: RoutePath): number[] {
  return cumDistances(path);
}
