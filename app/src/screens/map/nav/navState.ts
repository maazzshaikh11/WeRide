/**
 * C2 — shared navigation state (unwired).
 *
 * Turns the EKF fix + the active route into ONE NavState consumed by the camera
 * and the own marker, so they cannot drift apart. There is exactly one predictor:
 * `motionTrack`. `navPipeline.predicted` is deliberately ignored (using both would
 * compound the prediction and break §2.3).
 */
import type { VerifiedLocation } from '../../../models/verifiedLocation';
import { MotionTrack } from './motionTrack';
import { NavPipeline, RoutePath, alongPoint, cumOf } from './navPipeline';
import { preparedRoute } from '../../../utils/routeGeo';
import { T } from '../mapTuning';

export interface NavState {
  /** Where to draw the own marker now (snapped, then chased). */
  lat: number;
  lng: number;
  /** Where the camera aims — the same chased point, never a second prediction. */
  target: { lat: number; lng: number };
  heading: number;
  speed: number;
  /** Metres along the route, -1 when off route. */
  alongM: number;
  onRoute: boolean;
  /** No fix for longer than GPS_WEAK_AFTER_MS. */
  gpsWeak: boolean;
  /** Monotonic time of the fix this state derives from. */
  sourceAtMs: number;
}

const fixKey = (f: VerifiedLocation): string => `${f.timestamp_hlc}|${f.lat}|${f.lng}`;

/** Keep an already route-associated animation on the exact displayed geometry. */
function onRoutePoint(point: { lat: number; lng: number }, route: RoutePath | null): { lat: number; lng: number } {
  if (!route || route.length < 2) return point;
  const path = route as unknown as number[][];
  const projection = preparedRoute(path).index.nearest(point);
  return projection ? alongPoint(route, cumOf(route), projection.alongM) ?? point : point;
}

export class NavStateAdapter {
  private pipeline = new NavPipeline();
  private track = new MotionTrack();
  private state: NavState | null = null;
  private lastFixKey = '';
  private lastFixAt = 0;

  /**
   * `nowMs` must be monotonic (performance.now). The route is passed every call;
   * a caller that swaps routes must call `reset()` (the hook does it by key).
   */
  update(fix: VerifiedLocation | null, route: RoutePath | null, nowMs: number): NavState | null {
    if (fix && Number.isFinite(fix.lat) && Number.isFinite(fix.lng)) {
      const key = fixKey(fix);
      if (key !== this.lastFixKey) {
        this.lastFixKey = key;
        this.lastFixAt = nowMs;
        const nav = this.pipeline.update(
          { lat: fix.lat, lng: fix.lng, speed: Math.max(0, fix.speed_mps ?? 0), heading: fix.heading_deg ?? 0 },
          route,
          nowMs,
          fix.accuracy_m,
        );
        // Feed the SNAPPED point (not `nav.predicted`): one predictor only.
        // Use the MEASURED gap, not a fixed expected interval: forcing 1.5 s on a
        // 1 Hz stream predicted 50 % too far and the next sample pulled it back
        // (measured). factor 1.0 makes the chase reach the rider's true next
        // position; 0.8 left a permanent 0.2 x v x T lag (2.4 m at 12 m/s).
        this.track.sample(
          { lat: nav.lat, lng: nav.lng, speed: Math.max(0, fix.speed_mps ?? 0), heading: nav.heading },
          nowMs,
          { predMaxM: T.PRED_MAX_M, factor: 1 },
        );
        const at = nav.onRoute ? onRoutePoint(this.track.at(nowMs), route) : this.track.at(nowMs);
        // The camera aims at the chase TARGET (the predicted next position): at the
        // fix instant `at(now)` is still the previous point, so aiming there would
        // leave the camera a full interval behind — the S13 lag in another form.
        const aim = nav.onRoute ? onRoutePoint(this.track.targetPoint, route) : this.track.targetPoint;
        this.state = {
          lat: at.lat,
          lng: at.lng,
          target: aim,
          heading: nav.heading,
          speed: Math.max(0, fix.speed_mps ?? 0),
          alongM: nav.alongM,
          onRoute: nav.onRoute,
          gpsWeak: false,
          sourceAtMs: nowMs,
        };
        return this.state;
      }
    }

    if (!this.state) return null;
    const at = this.state.onRoute ? onRoutePoint(this.track.at(nowMs), route) : this.track.at(nowMs);
    const weak = nowMs - this.lastFixAt > T.GPS_WEAK_AFTER_MS;
    const frozen = nowMs - this.lastFixAt > T.DEADRECKON_MAX_MS;
    // Past the dead-reckon cap the marker FREEZES (never invents a newer place);
    // it only reports weak.
    this.state = { ...this.state, lat: frozen ? this.state.lat : at.lat, lng: frozen ? this.state.lng : at.lng, target: frozen ? { lat: this.state.lat, lng: this.state.lng } : at, gpsWeak: weak };
    return this.state;
  }

  /** A6: is the fix stale beyond the weak threshold (drives the plate + the tick)? */
  isWeak(nowMs: number): boolean {
    return this.state != null && nowMs - this.lastFixAt > T.GPS_WEAK_AFTER_MS;
  }

  /** Route change, ride reset, Safe Mode, unmount. */
  reset(): void {
    this.pipeline = new NavPipeline();
    this.track = new MotionTrack();
    this.state = null;
    this.lastFixKey = '';
    this.lastFixAt = 0;
  }

  get current(): NavState | null {
    return this.state;
  }
}

/**
 * What the camera and the own marker should use right now. With the pipeline
 * disabled (`nav` null) it is exactly the raw fix, so flag-OFF behaviour is
 * bit-identical to the M1 code path.
 */
export function followTarget(
  nav: NavState | null,
  fix: { lat: number; lng: number; heading_deg?: number } | null,
): { lat: number; lng: number; heading: number } | null {
  if (nav) return { lat: nav.target.lat, lng: nav.target.lng, heading: nav.heading };
  if (!fix) return null;
  return { lat: fix.lat, lng: fix.lng, heading: fix.heading_deg ?? 0 };
}

/** Stable identity for a route polyline (first/last/count is enough here). */
export function routeKey(route: RoutePath | null): string {
  if (!route || route.length < 2) return '';
  // The key must change whenever the GEOMETRY changes. Length + endpoints is not
  // enough: a reroute very often keeps both endpoints and a similar vertex count,
  // and the adapter then kept its old along-position, could not project onto the
  // new line, and stopped snapping the own marker (field: own dot beside the line
  // after a reroute). Sample a few interior points as well.
  const samples: string[] = [];
  const step = Math.max(1, Math.floor((route.length - 1) / 4));
  for (let i = 0; i < route.length; i += step) {
    const p = route[i];
    samples.push(`${p[0].toFixed(5)},${p[1].toFixed(5)}`);
  }
  const last = route[route.length - 1];
  samples.push(`${last[0].toFixed(5)},${last[1].toFixed(5)}`);
  return `${route.length}|${samples.join('|')}`;
}
