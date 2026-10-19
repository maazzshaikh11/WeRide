/**
 * ETA Feature Extractor for F4.6 WeRide Data Integration
 * 
 * Extracts 5-feature FlSample from RouteResponse + tracking location data.
 * 
 * Features (normalized to [0, 1) or [-1, 1]):
 * [0] normalized_eta: eta_minutes / 120 (clamped)
 * [1] normalized_distance: distance_km / 50 (clamped)
 * [2] normalized_speed: speedMps / 15 (clamped)
 * [3] normalized_heading_error: abs(headingDeg - route_heading) / 180
 * [4] normalized_nis_score: nisScore / 5 (clamped)
 * 
 * Label (checkpoint-based, NOT final arrival ground truth):
 * Computed at each location update as:
 *   elapsed_minutes = (current_time_ms - route_start_time_ms) / 60000
 *   remaining_eta = max(0, eta_minutes - elapsed_minutes)
 *   label = (remaining_eta - eta_minutes) / max(eta_minutes, 0.1)
 * 
 * This produces a self-supervised target that measures how much time remains
 * vs how much was predicted. It is NOT actual ETA error (no ground-truth
 * arrival time available in the repo).
 * 
 * PRIVACY: No raw lat/lng in features; only derived metrics (distance, heading error).
 */

import { FlSample } from './flDataStore';

export interface RouteSnapshot {
  route_id: string;
  distance_km: number;
  eta_minutes: number;
  path_points: number[][];
  route_start_time_ms: number; // local wallclock when route was provided
  destination: { lat: number; lng: number }; // for heading calculation
}

export interface LocationSnapshot {
  lat: number;
  lng: number;
  speedMps: number;
  headingDeg: number; // 0-360
  nisScore: number; // EKF confidence (0..?)
  timestampHlc: string; // informational only
}

/**
 * Compute heading angle from origin to destination (lat, lng) in degrees.
 * Returns bearing in [0, 360).
 */
function computeHeadingToDest(from: { lat: number; lng: number }, to: { lat: number; lng: number }): number {
  const dLng = to.lng - from.lng;
  const y = Math.sin(dLng * Math.PI / 180) * Math.cos(to.lat * Math.PI / 180);
  const x = Math.cos(from.lat * Math.PI / 180) * Math.sin(to.lat * Math.PI / 180) -
            Math.sin(from.lat * Math.PI / 180) * Math.cos(to.lat * Math.PI / 180) * Math.cos(dLng * Math.PI / 180);
  return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
}

/**
 * Normalize and clamp a value to [0, 1].
 */
function clamp01(value: number, max: number): number {
  if (max <= 0 || !isFinite(max)) return 0;
  return Math.min(1.0, Math.max(0, value / max));
}

/**
 * Compute absolute heading error in [0, 180].
 */
function headingError(actual: number, target: number): number {
  let diff = Math.abs(actual - target);
  if (diff > 180) diff = 360 - diff;
  return diff;
}

export class EtaFeatureExtractor {
  private _route: RouteSnapshot | null = null;
  private _location: LocationSnapshot | null = null;

  /**
   * Update the route information.
   */
  updateRoute(route: { route_id: string; distance_km: number; eta_minutes: number; path_points: number[][]; destination: { lat: number; lng: number } }): void {
    if (!route || route.eta_minutes <= 0 || route.distance_km < 0 || !isFinite(route.eta_minutes) || !isFinite(route.distance_km)) {
      this._route = null;
      return;
    }
    this._route = {
      route_id: route.route_id,
      distance_km: route.distance_km,
      eta_minutes: route.eta_minutes,
      path_points: route.path_points,
      destination: route.destination,
      route_start_time_ms: Date.now(),
    };
  }

  /**
   * Update the current location information.
   */
  updateLocation(location: LocationSnapshot): void {
    if (!location || !isFinite(location.speedMps) || !isFinite(location.headingDeg) || !isFinite(location.nisScore)) {
      this._location = null;
      return;
    }
    this._location = {
      lat: location.lat,
      lng: location.lng,
      speedMps: Math.max(0, location.speedMps),
      headingDeg: ((location.headingDeg % 360) + 360) % 360,
      nisScore: Math.max(0, location.nisScore),
      timestampHlc: location.timestampHlc,
    };
  }

  /**
   * Generate a FlSample from current route and location.
   * Returns null if insufficient data or invalid state.
   */
  toFlSample(): FlSample | null {
    if (!this._route || !this._location) {
      return null;
    }

    const route = this._route;
    const loc = this._location;

    try {
      // Compute target heading to destination
      const targetHeading = computeHeadingToDest(
        { lat: loc.lat, lng: loc.lng },
        route.destination
      );

      // Compute heading error (in [0, 180])
      const headErr = headingError(loc.headingDeg, targetHeading);

      // Extract and normalize features
      const features = new Float32Array([
        // [0] Normalized ETA (clamped to [0, 1])
        clamp01(route.eta_minutes, 120),

        // [1] Normalized distance (clamped to [0, 1])
        clamp01(route.distance_km, 50),

        // [2] Normalized speed (clamped to [0, 1])
        clamp01(loc.speedMps, 15),

        // [3] Normalized heading error (in [0, 1], already 0..180)
        headErr / 180,

        // [4] Normalized NIS score / EKF confidence (clamped to [0, 1])
        clamp01(loc.nisScore, 5),
      ]);

      // Compute checkpoint-based label (NOT final arrival ground truth)
      const elapsed_ms = Date.now() - route.route_start_time_ms;
      const elapsed_minutes = elapsed_ms / 60000;
      const remaining_eta = Math.max(0, route.eta_minutes - elapsed_minutes);

      // Label: (remaining - predicted) / predicted
      // This measures how time is progressing vs prediction.
      // When label ≈ 0, ride is on-time.
      // When label < 0, running late.
      // When label > 0, running early.
      const denom = Math.max(route.eta_minutes, 0.1);
      const label = (remaining_eta - route.eta_minutes) / denom;

      return { features, label };
    } catch (_e) {
      // On any error (NaN, Infinity, math error), return null
      return null;
    }
  }

  /**
   * Check if we have valid route and location data.
   */
  isReady(): boolean {
    return this._route !== null && this._location !== null;
  }

  /**
   * Reset state.
   */
  reset(): void {
    this._route = null;
    this._location = null;
  }
}
