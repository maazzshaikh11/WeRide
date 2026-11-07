/**
 * Extended Kalman Filter for GPS + IMU fusion.
 * State: [lat_deg, lng_deg, speed_mps, heading_deg] (4-state).
 *
 * Units:
 * - lat, lng, heading: degrees
 * - speed: m/s
 * - time: seconds
 *
 * Motion model:
 *   lat' = lat + (speed * dt * cos(heading*π/180)) / 111320
 *   lng' = lng + (speed * dt * sin(heading*π/180)) / (111320 * cos(lat*π/180))
 *   speed' = speed + accel * dt
 *   heading' = heading + headingRate * dt
 *
 * Phase 1 implementation (corrected):
 * - Jacobian F with correct degree/radian conversion factors
 * - Full covariance propagation: P = F P F^T + Q
 * - Measurement model: S = H P H^T + R (full 2x2, not diagonal)
 * - Joseph-form covariance update: P = (I-KH)P(I-KH)^T + KRK^T
 * - NIS follows chi-squared(2) distribution
 */

import { SpoofDetector } from './spoofDetector';

const NIS_DOF = 2;
const NIS_THRESHOLD_CHISQ_95 = 5.99;
const METERS_PER_DEGREE_LAT = 111320.0;
const DEG_TO_RAD = Math.PI / 180.0;
const RAD_TO_DEG = 180.0 / Math.PI;

/**
 * Measurement noise used when the platform reports no accuracy: 10 m, the
 * 1-sigma of a good consumer GPS fix.
 */
export const DEFAULT_MEASUREMENT_SIGMA_M = 10;
/** Below this the fix is suspiciously perfect — no real GPS is. */
const MIN_MEASUREMENT_SIGMA_M = 3;
/** Cap so one hopeless fix cannot flatten the filter. */
const MAX_MEASUREMENT_SIGMA_M = 1000;
/**
 * The position uncertainty a filter starts with when the fix reports no
 * accuracy: a cold GPS fix is good to ~50 m.
 */
export const DEFAULT_INITIAL_POSITION_SIGMA_M = 50;
/**
 * Initial position/speed and position/heading correlation. Without a non-zero
 * cross-covariance the speed and heading rows of the Kalman gain are exactly
 * zero (the gain *is* the cross-covariance), so those two states can never be
 * corrected from the track and stay at their dead-reckoned values — which is
 * what made a ride publish speed 0 and a heading of -732°.
 */
const INITIAL_POSITION_CORRELATION = 0.5;

export interface EkfParams {
  lat: number;
  lng: number;
  speed?: number;
  heading?: number;
  nisThreshold?: number;
  spoofTriggerTicks?: number;
  spoofRecoveryTicks?: number;
  q?: number[];
  r?: number[];
  /** Item 0 escape hatch: speed-scaled Q + Huber when true (default), flat Q when false. */
  vehicleModel?: boolean;
  /** Item 0 escape hatch: spoof on physical implausibility when true (default), NIS alone when false. */
  spoofGate?: boolean;
  /** Item 0 escape hatch: heading process noise (2 deg)^2 when true (default), (1 deg)^2 when false. */
  headingQ4?: boolean;
}

export interface EkfState {
  lat: number;
  lng: number;
  speed: number;
  heading: number;
  p: number[];
  spoofFlag: boolean;
  nisScore: number;
  /**
   * Wall-clock time (ms) the state was persisted. Optional for backward
   * compatibility with states written before staleness checks existed; when
   * present, loadEkfState() rejects states older than its max age.
   */
  savedAtMs?: number;
}

// Matrix helpers
function mat4x4Multiply(a: number[], b: number[]): number[] {
  const result = new Array(16).fill(0);
  for (let i = 0; i < 4; i++) {
    for (let j = 0; j < 4; j++) {
      for (let k = 0; k < 4; k++) {
        result[i * 4 + j] += a[i * 4 + k] * b[k * 4 + j];
      }
    }
  }
  return result;
}

function mat4x4Transpose(m: number[]): number[] {
  const result = new Array(16);
  for (let i = 0; i < 4; i++) {
    for (let j = 0; j < 4; j++) {
      result[j * 4 + i] = m[i * 4 + j];
    }
  }
  return result;
}

function mat4x4Add(a: number[], b: number[]): number[] {
  return a.map((v, i) => v + b[i]);
}

function mat4x2Multiply(a: number[], b: number[]): number[] {
  // a: 4x4, b: 4x2 -> result: 4x2
  const result = new Array(8).fill(0);
  for (let i = 0; i < 4; i++) {
    for (let j = 0; j < 2; j++) {
      for (let k = 0; k < 4; k++) {
        result[i * 2 + j] += a[i * 4 + k] * b[k * 2 + j];
      }
    }
  }
  return result;
}

function mat2x4Multiply(a: number[], b: number[]): number[] {
  // a: 2x4, b: 4x4 -> result: 2x4
  const result = new Array(8).fill(0);
  for (let i = 0; i < 2; i++) {
    for (let j = 0; j < 4; j++) {
      for (let k = 0; k < 4; k++) {
        result[i * 4 + j] += a[i * 4 + k] * b[k * 4 + j];
      }
    }
  }
  return result;
}

function mat2x2Multiply(a: number[], b: number[]): number[] {
  return [
    a[0] * b[0] + a[1] * b[2],
    a[0] * b[1] + a[1] * b[3],
    a[2] * b[0] + a[3] * b[2],
    a[2] * b[1] + a[3] * b[3],
  ];
}

function mat2x4Transpose(m: number[]): number[] {
  // 2x4 -> 4x2
  // m = [m00, m01, m02, m03,  (row 0)
  //      m10, m11, m12, m13]  (row 1)
  // result = [m00, m10,  (row 0)
  //           m01, m11,  (row 1)
  //           m02, m12,  (row 2)
  //           m03, m13]  (row 3)
  return [m[0], m[4], m[1], m[5], m[2], m[6], m[3], m[7]];
}

function mat4x2Transpose(m: number[]): number[] {
  // 4x2 -> 2x4
  return [m[0], m[2], m[4], m[6], m[1], m[3], m[5], m[7]];
}

function mat2x2Transpose(m: number[]): number[] {
  return [m[0], m[2], m[1], m[3]];
}

function mat2x2Determinant(m: number[]): number {
  return m[0] * m[3] - m[1] * m[2];
}

/**
 * Attempt to invert a 2x2 matrix.
 * Returns null if the matrix is degenerate and cannot be safely inverted.
 *
 * Singularity policy:
 * 1. If scale (max diagonal) is zero, the matrix is genuinely degenerate.
 *    Regularization is NOT applied: there is no physical noise floor to lift,
 *    and inventing one would produce a meaningless inverse. Reject immediately.
 * 2. If scale > 0 but |det| < relEps * scale², the matrix is near-singular.
 *    Retry with controlled regularization S + λI where λ = √relEps * scale.
 *    This lifts the eigenvalues by a fraction of the existing noise floor.
 * 3. If still singular after retry, return null — caller must skip the update.
 *
 * Never returns an unrelated diagonal matrix as a fake inverse.
 * The relEps = 1e-12 relative threshold handles GPS-scale values (degrees²
 * ~ 1e-7) whose determinants (~1e-14) would be falsely rejected by any
 * absolute epsilon ≥ 1e-14.
 */
function mat2x2Invert(m: number[]): number[] | null {
  // Step 1: check for genuinely zero/degenerate matrix BEFORE regularization.
  // Do NOT apply the 1e-100 floor here: a truly zero matrix must be rejected,
  // not laundered into λI via a fake scale.
  const scale = Math.max(Math.abs(m[0]), Math.abs(m[3]));
  if (scale === 0) {
    // Both diagonal entries are zero → S is numerically zero; reject.
    return null;
  }

  const relEps = 1e-12;
  const threshold = relEps * scale * scale;
  const det = mat2x2Determinant(m);

  // Step 2: direct inversion if well-conditioned.
  if (Math.abs(det) >= threshold) {
    const invDet = 1 / det;
    return [m[3] * invDet, -m[1] * invDet, -m[2] * invDet, m[0] * invDet];
  }

  // Step 3: near-singular — retry with controlled regularization S + λI.
  // λ is proportional to scale so it represents a genuine (tiny) noise floor.
  const lambda = Math.sqrt(relEps) * scale; // ~1e-6 × scale
  const regularized = [m[0] + lambda, m[1], m[2], m[3] + lambda];
  const newDet = mat2x2Determinant(regularized);
  const newScale = Math.max(Math.abs(regularized[0]), Math.abs(regularized[3]));
  const newThreshold = relEps * newScale * newScale;
  if (Math.abs(newDet) >= newThreshold) {
    const invDet = 1 / newDet;
    return [
      regularized[3] * invDet,
      -regularized[1] * invDet,
      -regularized[2] * invDet,
      regularized[0] * invDet,
    ];
  }

  // Still singular after regularization — safe rejection.
  return null;
}


export class Ekf {
  lat: number;
  lng: number;
  speed: number;
  heading: number;

  P: number[] = new Array(16).fill(0);
  private _Q: number[];
  private _R: number[];
  nisScore = 0;

  /**
   * True when the most recent call to update() was rejected because the
   * innovation covariance S was degenerate and could not be safely inverted.
   * Distinct from NIS = 0 (which is a valid result when the innovation is zero).
   * Reset to false on any successful (accepted) update.
   */
  lastUpdateRejected = false;

  private _spoofDetector: SpoofDetector;
  private _vehicleModel: boolean;
  private _spoofGate: boolean;

  readonly nisThreshold: number;
  readonly spoofTriggerTicks: number;
  readonly spoofRecoveryTicks: number;

  constructor(params: EkfParams) {
    this.lat = params.lat;
    this.lng = params.lng;
    this.speed = params.speed ?? 0;
    this.heading = params.heading ?? 0;
    this.nisThreshold = params.nisThreshold ?? NIS_THRESHOLD_CHISQ_95;
    this.spoofTriggerTicks = params.spoofTriggerTicks ?? 3;
    this.spoofRecoveryTicks = params.spoofRecoveryTicks ?? 5;

    // Initialize P with reasonable uncertainty
    // GPS cold start: ~50m = ~0.00045 deg
    // Speed unknown: ~5 m/s
    // Heading unknown: ~180 deg
    const gpsUncertainty = 50 / METERS_PER_DEGREE_LAT; // 50m in degrees
    this.P[0] = gpsUncertainty * gpsUncertainty; // lat variance
    this.P[5] = gpsUncertainty * gpsUncertainty; // lng variance
    this.P[10] = 25; // speed variance: (5 m/s)²
    this.P[15] = 32400; // heading variance: (180 deg)²
    this._seedCorrelations();

    // Q: Process noise covariance (4x4 diagonal)
    // Derived from IMU noise assumptions:
    // - Position drift: ~0.1m over 1s prediction = 0.1/111320 deg/s
    // - Speed drift from accel noise: ~0.1 m/s² over 1s = 0.1 m/s per step
    // - Heading drift: ~1 deg/s gyro noise
    if (params.q && params.q.length === 16) {
      this._Q = params.q;
    } else {
      this._Q = new Array(16).fill(0);
      // C1: the old 0.1 m/s drift assumed the position could not be wrong by more
      // than decimetres between fixes. Through a 3.75 m/s² launch it is wrong by
      // ~10 m, and with R = (5 m)² the gain stayed at 0.04, so the published point
      // took 10 s to catch up (no-IMU cruise p95 9.5 m). 0.5·a·dt² with a 3 m/s²
      // design acceleration is the real uncertainty per step.
      const posDriftDeg = 1.0 / METERS_PER_DEGREE_LAT;
      this._Q[0] = posDriftDeg * posDriftDeg; // lat process noise
      this._Q[5] = posDriftDeg * posDriftDeg; // lng process noise
      this._Q[10] = 0.01; // speed process noise: (0.1 m/s)²
      // D2: (2 deg)², not (1 deg)². Real gyros carry a ~1.5 deg/s bias and a tilted
      // mount; at (1 deg)² the filter trusted the gyro far more than it deserves and
      // drifted 2.6 m more laterally than GPS-only in S12, 2.8 m in S1. At (2 deg)²
      // the position updates win: S12 lateral p95 9.07 -> 6.03 m (GPS-only 6.44).
      this._Q[15] = params.headingQ4 === false ? 1 : 4; // (2 deg)² unless the escape hatch is off
    }

    this._vehicleModel = params.vehicleModel !== false;
    this._spoofGate = params.spoofGate !== false;

    // R: Measurement noise covariance (2x2)
    // Assuming 10m GPS 1-sigma accuracy
    if (params.r && params.r.length === 4) {
      this._R = params.r;
    } else {
      const gpsStdDeg = 10 / METERS_PER_DEGREE_LAT; // 10m in degrees
      this._R = [gpsStdDeg * gpsStdDeg, 0, 0, gpsStdDeg * gpsStdDeg];
    }

    this._spoofDetector = new SpoofDetector({
      threshold: this.nisThreshold,
      triggerTicks: this.spoofTriggerTicks,
      recoveryTicks: this.spoofRecoveryTicks,
    });
  }

  get spoofFlag(): boolean {
    return this._spoofDetector.isFlagged;
  }

  /**
   * Seed a weak correlation between the position and the speed / heading
   * states. The Kalman gain for a state is its cross-covariance with the
   * measured quantity, so with a diagonal covariance the speed and heading
   * rows of the gain stay at zero and those states are never corrected from
   * the track — they only ever accumulate dead-reckoning error.
   *
   * Each pair follows the motion model's direction cosines: a step covers
   * speed·cos(heading) north and speed·sin(heading) east (and a heading error
   * rotates that step by ±sin/cos). Seeding only (lat,speed) and
   * (lng,heading) — the north-only case — left an eastbound ride, whose fixes
   * move in lng, unable to correct the speed at all.
   */
  private _seedCorrelations(): void {
    const posSigma = Math.sqrt(Math.max(this.P[0], 0)); // degrees
    const speedSigma = Math.sqrt(Math.max(this.P[10], 0)); // m/s
    const headingSigma = Math.sqrt(Math.max(this.P[15], 0)); // degrees
    const posSpeed = posSigma * speedSigma * INITIAL_POSITION_CORRELATION;
    const posHeading = posSigma * headingSigma * INITIAL_POSITION_CORRELATION;
    const headingRad = this.heading * DEG_TO_RAD;
    const cosH = Math.cos(headingRad);
    const sinH = Math.sin(headingRad);
    this.P[0 * 4 + 2] = posSpeed * cosH;
    this.P[2 * 4 + 0] = posSpeed * cosH;
    this.P[1 * 4 + 3] = posHeading * cosH;
    this.P[3 * 4 + 1] = posHeading * cosH;
    this.P[0 * 4 + 3] = -posHeading * sinH;
    this.P[3 * 4 + 0] = -posHeading * sinH;
    this.P[1 * 4 + 2] = posSpeed * sinH;
    this.P[2 * 4 + 1] = posSpeed * sinH;
  }

  /**
   * The 1-sigma measurement noise of a fix, from the accuracy the platform
   * reported. A fix that admits it is 500 m accurate must not be judged
   * against a 10 m measurement noise: that is what made a cell/wifi fix look
   * like a spoof and froze the filter.
   */
  private _measurementSigma(accuracyM?: number): number {
    if (accuracyM == null || !Number.isFinite(accuracyM) || accuracyM <= 0) {
      return DEFAULT_MEASUREMENT_SIGMA_M;
    }
    return Math.min(Math.max(accuracyM, MIN_MEASUREMENT_SIGMA_M), MAX_MEASUREMENT_SIGMA_M);
  }

  /** Keep the heading inside [0, 360) and the speed non-negative. */
  private _normaliseState(): void {
    this.heading = ((this.heading % 360) + 360) % 360;
    if (this.speed < 0) this.speed = 0;
  }

  /**
   * Serialize current EKF state.
   */
  toState(): EkfState {
    return {
      lat: this.lat,
      lng: this.lng,
      speed: this.speed,
      heading: this.heading,
      p: [...this.P],
      spoofFlag: this.spoofFlag,
      nisScore: this.nisScore,
    };
  }

  /**
   * Reconstruct an Ekf instance from serialized state.
   */
  static fromState(state: EkfState, params?: Partial<EkfParams>): Ekf {
    const ekf = new Ekf({
      lat: state.lat,
      lng: state.lng,
      speed: state.speed,
      heading: state.heading,
      ...params,
    });
    ekf.P = [...state.p];
    ekf.nisScore = state.nisScore;
    ekf._spoofDetector = new SpoofDetector({
      threshold: ekf.nisThreshold,
      triggerTicks: ekf.spoofTriggerTicks,
      recoveryTicks: ekf.spoofRecoveryTicks,
      flagged: state.spoofFlag,
    });
    return ekf;
  }

  /**
   * Seed the filter at a known position (first GPS fix / cold start).
   *
   * Without this, a filter constructed at the (0,0) sentinel treats the first
   * real fix (thousands of km away) as a colossal innovation: the state and
   * covariance blow up (speed/heading diverge, NIS explodes). Initialising at
   * the first fix makes the following updates small and well-behaved.
   *
   * Resets covariance to the cold-start prior, clears NIS, and re-arms the
   * spoof detector (a fresh fix is not a spoof). Heading is optional and, when
   * supplied, normalised into [0, 360).
   *
   * @param accuracyM The accuracy the fix reported. It sets the initial
   *   position uncertainty: a fix that admits it is 8 m accurate must not be
   *   given a 50 m prior, or the filter lags behind the rider for several
   *   seconds and every one of those innovations looks like a spoof.
   */
  initialize(lat: number, lng: number, heading?: number, accuracyM?: number): void {
    this.lat = lat;
    this.lng = lng;
    this.speed = 0;
    this.heading =
      heading != null && Number.isFinite(heading) ? ((heading % 360) + 360) % 360 : 0;

    this.P = new Array(16).fill(0);
    const sigmaM = Math.min(
      Math.max(accuracyM != null && Number.isFinite(accuracyM) ? accuracyM : DEFAULT_INITIAL_POSITION_SIGMA_M, 5),
      100,
    );
    const gpsUncertainty = sigmaM / METERS_PER_DEGREE_LAT; // ~the fix's own accuracy
    this.P[0] = gpsUncertainty * gpsUncertainty;
    this.P[5] = gpsUncertainty * gpsUncertainty;
    this.P[10] = 25; // (5 m/s)²
    this.P[15] = 32400; // (180°)²
    this._seedCorrelations();

    this.nisScore = 0;
    this.lastUpdateRejected = false;
    this._spoofDetector = new SpoofDetector({
      threshold: this.nisThreshold,
      triggerTicks: this.spoofTriggerTicks,
      recoveryTicks: this.spoofRecoveryTicks,
    });
  }

  /**
   * Re-seed the filter at a position it has lost, without throwing away the
   * speed and heading it already estimated: the position is what got lost,
   * not the motion. A plain initialize() would drop the speed back to 0 and
   * make the rider look stationary again.
   */
  reacquire(lat: number, lng: number, heading?: number, accuracyM?: number): void {
    const speed = this.speed;
    const keepHeading = heading == null && Number.isFinite(this.heading) ? this.heading : heading;
    this.initialize(lat, lng, keepHeading, accuracyM);
    this.speed = speed;
  }

  /**
   * Predict step.
   * @param dt Time step (seconds)
   * @param accelForward Forward acceleration (m/s²) - NOTE: simplified model, see limitation in README
   * @param headingRate Heading rate (deg/s)
   */
  predict(dt: number, accelForward: number, headingRate: number): void {
    // Compute Jacobian F at current state
    const F = this._computeJacobianF(dt);

    // Covariance propagation: P = F P F^T + Q·dt.
    // M2.6c: process noise scales with the REAL step (sigma^2 · dt) and with the
    // rider's speed — a parked phone must not gain uncertainty as fast as a bike
    // at 30 m/s, and a 2 s background tick must not reuse a 1 s noise budget.
    const FT = mat4x4Transpose(F);
    const FP = mat4x4Multiply(F, this.P);
    const FPFt = mat4x4Multiply(FP, FT);
    this.P = mat4x4Add(FPFt, this._qFor(dt));

    // Update state
    const headingRad = this.heading * DEG_TO_RAD;
    const latRad = this.lat * DEG_TO_RAD;
    const cosHeading = Math.cos(headingRad);
    const sinHeading = Math.sin(headingRad);
    const cosLat = Math.cos(latRad);

    // Item 2 / G6: integrate position with the AVERAGE of the pre- and post-step
    // speed (trapezoid) when the vehicle model is on. The old order advanced with
    // the pre-update speed and then added the acceleration, which overshoots a
    // braking rider by |a|*dt²/2 (1.5 m at 3 m/s²) and undershoots a launch.
    const vNext = this.speed + accelForward * dt;
    const vInt = this._vehicleModel ? (this.speed + vNext) / 2 : this.speed;
    this.lat += (vInt * dt * cosHeading) / METERS_PER_DEGREE_LAT;
    this.lng += (vInt * dt * sinHeading) / (METERS_PER_DEGREE_LAT * cosLat);
    this.speed = vNext;
    this.heading += headingRate * dt;
    this._normaliseState();

    this._ensurePValid();
  }

  /**
   * Compute Jacobian F with correct degree/radian conversions.
   *
   * Derivatives include π/180 factors where state variables are in degrees:
   * - ∂lat'/∂heading includes π/180
   * - ∂lng'/∂lat includes π/180
   * - ∂lng'/∂heading includes π/180
   *
   * Exposed as a non-private (but underscore-prefixed) method so that
   * tests can call the ACTUAL production Jacobian for validation without
   * duplicating the analytical formula.
   *
   * @internal Do not call from application code outside this module.
   */
  _computeJacobianF(dt: number): number[] {
    const F = new Array(16).fill(0);

    const headingRad = this.heading * DEG_TO_RAD;
    const latRad = this.lat * DEG_TO_RAD;
    const cosHeading = Math.cos(headingRad);
    const sinHeading = Math.sin(headingRad);
    const cosLat = Math.cos(latRad);
    const sinLat = Math.sin(latRad);
    const cos2Lat = cosLat * cosLat;

    const K = METERS_PER_DEGREE_LAT;

    // Row 0: ∂lat'/∂*
    F[0] = 1; // ∂lat'/∂lat
    F[1] = 0; // ∂lat'/∂lng
    F[2] = (dt * cosHeading) / K; // ∂lat'/∂speed
    F[3] = -(dt * this.speed * sinHeading * DEG_TO_RAD) / K; // ∂lat'/∂heading (includes π/180)

    // Row 1: ∂lng'/∂*
    F[4] = (dt * this.speed * sinHeading * sinLat * DEG_TO_RAD) / (K * cos2Lat); // ∂lng'/∂lat (includes π/180)
    F[5] = 1; // ∂lng'/∂lng
    F[6] = (dt * sinHeading) / (K * cosLat); // ∂lng'/∂speed
    F[7] = (dt * this.speed * cosHeading * DEG_TO_RAD) / (K * cosLat); // ∂lng'/∂heading (includes π/180)

    // Row 2: ∂speed'/∂*
    F[10] = 1; // ∂speed'/∂speed

    // Row 3: ∂heading'/∂*
    F[15] = 1; // ∂heading'/∂heading

    return F;
  }

  /**
   * Q for one step: the base matrix scaled by dt, with the speed/heading rows
   * widened by the rider's speed (bounded 1..3x).
   */
  private _qFor(dtSeconds: number): number[] {
    const dt = Math.min(2, Math.max(0.05, dtSeconds));
    // Item 0: with the vehicle model OFF, the flat pre-M2.6c Q is restored
    // (dt only, no speed widening) so the old behaviour is bit-identical.
    const fast = this._vehicleModel ? Math.min(3, 1 + Math.abs(this.speed) / 15) : 1;
    const q = [...this._Q];
    q[10] *= dt * fast; // speed variance
    q[15] *= dt * fast; // heading variance
    q[0] *= dt;
    q[5] *= dt;
    return q;
  }

  /**
   * Fuse a speed measurement (the platform's Doppler speed).
   *
   * A position-only filter can only infer the speed from the track, and it
   * infers it slowly and noisily. The platform's Doppler speed is far better,
   * so it is fused as a 1-D measurement on the speed state (speed aiding).
   */
  updateSpeed(speedMps: number, sigmaM = 1): void {
    if (!Number.isFinite(speedMps)) return;
    // C1-F: after a long run the speed variance collapses and the Kalman gain for
    // a fresh Doppler reading falls to ~0.05, so the published speed lags a real
    // launch by ~5 m/s for 8 s (measured). The fix must stay CONSISTENT with the
    // covariance, so the variance is inflated to the measurement noise BEFORE the
    // update (a legitimate prior for each new platform reading). The gain is then
    // derived from that P, never forced: K = P/(P+sigma^2) >= 0.5, and the
    // posterior speed variance can never fall below sigma^2/2.
    const floor = sigmaM * sigmaM;
    if (this.P[10] < floor) this.P[10] = floor;
    const S = this.P[10] + floor;
    if (!Number.isFinite(S) || S <= 0) return;
    const K = this.P[10] / S;
    this.speed += K * (speedMps - this.speed);
    // The speed row of the covariance shrinks; its correlation with the other
    // states is kept (scaled by the same factor).
    for (let j = 0; j < 4; j++) {
      this.P[2 * 4 + j] = (1 - K) * this.P[2 * 4 + j];
      if (j !== 2) this.P[j * 4 + 2] = (1 - K) * this.P[j * 4 + 2];
    }
    this._normaliseState();
    this._ensurePValid();
  }

  /**
   * Fuse a GPS fix.
   * @param accuracyM The accuracy the platform reported for this fix (metres).
   *   It sets the measurement noise: judging a 500 m-accurate fix against a
   *   10 m noise makes every real measurement look like a spoof.
   */
  update(gpsLat: number, gpsLng: number, accuracyM?: number): number {
    const innovLat = gpsLat - this.lat;
    const innovLng = gpsLng - this.lng;

    // H: Measurement Jacobian (2x4)
    const H = [1, 0, 0, 0, 0, 1, 0, 0];

    // R: this fix's own measurement noise (1-sigma from the reported accuracy).
    // Without a reported accuracy the configured noise (default 10 m) is used.
    const sigmaDeg =
      accuracyM == null ? null : this._measurementSigma(accuracyM) / METERS_PER_DEGREE_LAT;
    const R =
      sigmaDeg == null
        ? this._R
        : [sigmaDeg * sigmaDeg, 0, 0, sigmaDeg * sigmaDeg];

    // S = H P H^T + R (2x2, full matrix)
    const HP = mat2x4Multiply(H, this.P);
    const HT = mat2x4Transpose(H);
    const HPHt = new Array(4).fill(0);
    for (let i = 0; i < 2; i++) {
      for (let j = 0; j < 2; j++) {
        for (let k = 0; k < 4; k++) {
          HPHt[i * 2 + j] += HP[i * 4 + k] * HT[k * 2 + j];
        }
      }
    }
    let S = [
      HPHt[0] + R[0],
      HPHt[1] + R[1],
      HPHt[2] + R[2],
      HPHt[3] + R[3],
    ];

    // M2.6c robust weighting: an ISOLATED large innovation widens R instead of
    // being treated as an attack. The spoof flag still needs sustained evidence
    // (SpoofDetector.triggerTicks), so a single turn or a multipath burst cannot
    // trip it — but a real spoof still does after three ticks.
    const nisRaw = (() => {
      const inv = mat2x2Invert(S);
      if (!inv) return 0;
      return innovLat * (inv[0] * innovLat + inv[1] * innovLng) + innovLng * (inv[2] * innovLat + inv[3] * innovLng);
    })();
    // Detection always sees the RAW NIS (the chi-squared statistic); robustness
    // only widens the gain's S, so the reported nisScore and the spoof detector
    // keep their statistical meaning.
    this.nisScore = nisRaw;
    if (this._vehicleModel && nisRaw > this.nisThreshold && !this._spoofDetector.isFlagged) {
      const k = Math.min(8, nisRaw / this.nisThreshold);
      S = [S[0] * k, S[1] * k, S[2] * k, S[3] * k];
    }

    // Attempt to invert S. If S is degenerate (zero scale or irreversibly
    // near-singular after regularization), reject the update entirely.
    // Do NOT write nisScore = 0: NIS = 0 is a valid result for a zero-innovation
    // update and must not be conflated with a rejected update.
    const Sinv = mat2x2Invert(S);
    if (Sinv === null) {
      // Mark rejection explicitly so callers can distinguish this from NIS = 0.
      // State, covariance, and nisScore are all left unchanged.
      this.lastUpdateRejected = true;
      return this.nisScore;
    }

    // S was successfully inverted — this is an accepted update.
    this.lastUpdateRejected = false;

    if (!Number.isFinite(this.nisScore) || this.nisScore < 0) {
      this.nisScore = Math.max(0, this.nisScore || 0);
    }

    // A spoof is a physically impossible move, not a statistically unusual one.
    // A slow GPS drift (S11) or a bend (S12) raises NIS for many consecutive
    // ticks; without this gate they were flagged as attacks (19% of fixes).
    const innovM = Math.hypot(
      innovLat * METERS_PER_DEGREE_LAT,
      innovLng * METERS_PER_DEGREE_LAT * Math.cos(this.lat * DEG_TO_RAD),
    );
    const allowedM = Math.max(30, Math.abs(this.speed) * 3 + 30);
    // Item 0: escape hatch off -> the old NIS-only detector.
    this._spoofDetector.update(this._spoofGate ? (innovM > allowedM ? this.nisScore : 0) : this.nisScore);

    if (this.spoofFlag) {
      return this.nisScore;
    }

    // Kalman gain K = P H^T S^-1 (4x2)
    const PHt = mat4x2Multiply(this.P, HT);
    const K = new Array(8).fill(0);
    for (let i = 0; i < 4; i++) {
      for (let j = 0; j < 2; j++) {
        for (let k = 0; k < 2; k++) {
          K[i * 2 + j] += PHt[i * 2 + k] * Sinv[k * 2 + j];
        }
      }
    }

    // State update
    this.lat += K[0] * innovLat + K[1] * innovLng;
    this.lng += K[2] * innovLat + K[3] * innovLng;
    this.speed += K[4] * innovLat + K[5] * innovLng;
    this.heading += K[6] * innovLat + K[7] * innovLng;
    this._normaliseState();

    // Joseph form covariance update: P = (I-KH)P(I-KH)^T + KRK^T
    const KH = new Array(16).fill(0);
    for (let i = 0; i < 4; i++) {
      for (let j = 0; j < 4; j++) {
        for (let k = 0; k < 2; k++) {
          KH[i * 4 + j] += K[i * 2 + k] * H[k * 4 + j];
        }
      }
    }

    const I_KH = new Array(16);
    for (let i = 0; i < 4; i++) {
      for (let j = 0; j < 4; j++) {
        I_KH[i * 4 + j] = (i === j ? 1 : 0) - KH[i * 4 + j];
      }
    }

    const I_KH_T = mat4x4Transpose(I_KH);
    const term1 = mat4x4Multiply(mat4x4Multiply(I_KH, this.P), I_KH_T);

    // K R K^T
    const KR = new Array(8).fill(0);
    for (let i = 0; i < 4; i++) {
      for (let j = 0; j < 2; j++) {
        for (let k = 0; k < 2; k++) {
          KR[i * 2 + j] += K[i * 2 + k] * R[k * 2 + j];
        }
      }
    }

    const KT = mat4x2Transpose(K);
    const term2 = new Array(16).fill(0);
    for (let i = 0; i < 4; i++) {
      for (let j = 0; j < 4; j++) {
        for (let k = 0; k < 2; k++) {
          term2[i * 4 + j] += KR[i * 2 + k] * KT[k * 4 + j];
        }
      }
    }

    this.P = mat4x4Add(term1, term2);
    this._ensurePValid();

    return this.nisScore;
  }

  private _ensurePValid(): void {
    // Symmetrize
    for (let i = 0; i < 4; i++) {
      for (let j = i + 1; j < 4; j++) {
        const avg = (this.P[i * 4 + j] + this.P[j * 4 + i]) / 2;
        this.P[i * 4 + j] = avg;
        this.P[j * 4 + i] = avg;
      }
    }

    // Detect non-finite entries — do NOT silently replace with identity.
    // Numerical corruption must be surfaced explicitly so callers can decide
    // whether to reinitialize or halt. Replacing with an arbitrary identity
    // would hide real bugs and produce misleading filter outputs.
    for (let i = 0; i < 16; i++) {
      if (!Number.isFinite(this.P[i])) {
        throw new Error(
          `EKF covariance P[${i}] became non-finite (${this.P[i]}). ` +
          'This indicates numerical instability. Reinitialize the filter.'
        );
      }
    }
  }

  get accuracyM(): number {
    return Math.sqrt(Math.max(this.P[0], 0)) * METERS_PER_DEGREE_LAT;
  }

  get Q(): number[] {
    return this._Q;
  }

  get R(): number[] {
    return this._R;
  }

  static readonly METERS_PER_DEGREE_LAT = METERS_PER_DEGREE_LAT;
  static readonly DEG_TO_RAD = DEG_TO_RAD;
}

export { NIS_DOF, NIS_THRESHOLD_CHISQ_95, METERS_PER_DEGREE_LAT };
