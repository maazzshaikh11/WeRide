/**
 * Ties sensors → EKF → publisher. The on-device tracking service.
 * Runs at 1 Hz (configurable). Uses Person B's HLC for timestamps.
 * Ported from tracking_service.dart.
 *
 * Phase 1: Passes IMU acceleration (not speed) to EKF for dead-reckoning.
 * Phase 3: Holds a concrete HLC and persists state on every tick via hlcStore.
 *
 * Caller integration (Phase 6):
 *   const hlc = loadHlc();
 *   const service = new TrackingService({ ..., hlc });
 *
 * TODO: background execution (react-native-background-geolocation on Android,
 * always-on location permission on iOS).
 */

import { Ekf } from './ekf';
import { SensorStream, GpsFixMeta } from './sensorStream';
import { LocationPublisher, VerifiedLocationPayload } from './locationPublisher';
import { requestLocationPermission } from './permissions';
import { persistHlc } from './hlcStore';
import { persistEkf } from './ekfStore';
import { FixConsensus, TRACK_STALE_MS } from './fixConsensus';
import { mark, pushHold, pushTick } from './debugTrace';
import { HLC } from '@hazard/hlc/hlc';

/**
 * Minimal HLC interface — kept for other consumers that only need now().
 * TrackingService itself requires the concrete HLC class for persistence.
 */
export interface HlcSource {
  now(): string;
}

export interface TrackingServiceParams {
  ekf: Ekf;
  sensors: SensorStream;
  publisher: LocationPublisher;
  /** Must be a concrete HLC instance so TrackingService can persist state. */
  hlc: HLC;
  tickMs?: number;
  /**
   * When true, the published fix is the raw GPS coordinate instead of the EKF
   * estimate: no prediction, no spoof gate, no fusion. Speed / heading come
   * from the platform or from the delta between consecutive raw fixes. Used to
   * compare against the filtered path and to unblock devices whose filter is
   * slow to converge; the EKF is still updated so flipping back is seamless.
   */
  rawGps?: boolean;
  /**
   * True when the EKF was restored from persisted state (already positioned).
   * In that case the first fix is applied as an update; otherwise the first fix
   * initialises the filter at the real position (avoids the (0,0) cold-start
   * divergence described in Ekf.initialize).
   */
  ekfInitialized?: boolean;
  /**
   * M2.3 (`tracking.holdFix`): keep feeding position measurements while the rider is
   * held (inflated R), and ease the published fix out of the hold instead of
   * jumping to the filter's estimate on release. Default off = old behaviour.
   */
  holdFix?: boolean;
  /**
   * M2/C1 (`tracking.predictPublish`): advance the EKF to tick time with its own
   * speed and heading when no IMU sample is available, so a published fix is the
   * state at publish time, not the state at the last fix.
   */
  predictPublish?: boolean;
  /** Item 0: use the real elapsed dt (default) or the nominal tick interval. */
  realDt?: boolean;
  /** Item 0: drop hopeless/stale fixes (default) or fuse everything the consensus allows. */
  cleanInput?: boolean;
  /** Limit how long a live ride may publish predictions without a new measurement. */
  maxPredictionAgeMs?: number;
  /** E: called once per rejected mock-provider fix (the rider notice + counter). */
  onMockLocation?: () => void;
}

/** One accepted raw fix, kept for the speed / stillness judgement. */
interface FixSample {
  lat: number;
  lng: number;
  accuracyM: number;
  atMs: number;
}

const METERS_PER_DEG_LAT = 111320;

/**
 * Consecutive ticks without an IMU sample after which fusion is considered
 * degraded (GPS-only velocity prediction). Exposed via `imuDegraded` so the UI
 * can be honest; the service never fabricates an IMU reading to fill the gap.
 */
const IMU_DEGRADED_TICKS = 5;

/** M2.6b-2: a fix worse than this is dropped (the first fix is exempt). */
const MAX_ACCEPT_ACCURACY_M = 35;
/** Cached or out-of-order measurements must not be mistaken for live GPS. */
const MAX_GPS_FIX_AGE_MS = 30_000;

/** Item 1: after this long without an accepted fix, rescue with the best recent one. */
const GPS_RESCUE_AFTER_MS = 5000;
/** Recent hopeless fixes kept for the rescue (one per second). */
const GPS_RESCUE_BUFFER = 6;
/** Floor for a rescued fix's accuracy, and the R inflation applied to it. */
const GPS_RESCUE_MIN_ACCURACY_M = 30;
const GPS_RESCUE_R_MULT = 2;

/** C1: below this longitudinal acceleration the rider is braking hard — do not
 *  extrapolate forward (the prediction would overshoot the stop). */
const PRED_DECEL_CUTOFF_MPS2 = -2;

/** Bounds for the real integration step (M2.6b-1). */
const MIN_TICK_DT_S = 0.2;
const MAX_TICK_DT_S = 2.0;

/**
 * Stationary hold. Standing still, the filter dead-reckons from IMU noise (speed
 * never decays) and follows a few metres of GPS jitter per fix, so the avatar
 * visibly wanders on every crew member's map. Below this speed and inside this
 * radius the published fix is frozen and the filter's speed is zeroed; walking
 * or riding out of either releases it. The radius grows with the reported
 * accuracy so a noisy fix cannot fake a move.
 */
const STILL_SPEED_MPS = 0.7;
const STILL_RADIUS_M = 12;
/** Require several independent moving fixes before releasing a parked rider. */
const DEPARTURE_SPEED_MPS = 0.8;
const DEPARTURE_FIXES = 3;
/** A platform speed older than this is ignored (the rider may have moved since). */
const PLATFORM_SPEED_MAX_AGE_MS = 10_000;

/**
 * Above this the platform speed is not a vehicle speed (a bad or spoofed
 * reading) and must not be fused into the filter.
 */
const MAX_PLAUSIBLE_SPEED_MPS = 100;

/** 1-sigma of the platform's Doppler speed. */
const PLATFORM_SPEED_SIGMA_M = 0.5;

/** 1-sigma of a speed derived from the displacement between two fixes. */
const DERIVED_SPEED_SIGMA_M = 2;

/** How many recent fixes are kept to derive a speed without a platform speed. */
const FIX_HISTORY_SIZE = 6;

/** The window the derived speed is measured over. */
const SPEED_WINDOW_MS = 5000;

/** The derived speed needs at least this much time between two fixes. */
const MIN_SPEED_BASELINE_S = 2;

function distanceMeters(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const dNorth = (b.lat - a.lat) * METERS_PER_DEG_LAT;
  const dEast = (b.lng - a.lng) * METERS_PER_DEG_LAT * Math.cos((a.lat * Math.PI) / 180);
  return Math.hypot(dNorth, dEast);
}

export class TrackingService {
  private _ekf: Ekf;
  private _sensors: SensorStream;
  private _publisher: LocationPublisher;
  private _hlc: HLC;
  private _tickMs: number;
  private _rawGps: boolean;
  private _ekfInitialized: boolean;
  private _timer?: ReturnType<typeof setInterval>;
  private _running = false;
  private _hasInitialFix = false;
  /** Item 1: fixes dropped by input cleaning, newest last (rescue candidates). */
  private _hopeless: FixSample[] = [];
  /** Item 1: last time a fix was actually fused (ms). */
  private _lastAcceptedAtMs = 0;
  /** Item 1: true while the last accepted fix was a rescued hopeless one. */
  private _gpsWeak = false;
  private _onMockLocation: (() => void) | null;
  /** C1: the filter's position straight after the last fusion (never predicted). */
  private _fused: { lat: number; lng: number } | null = null;
  private _lastHeld = false;
  private _imuMissingTicks = 0;
  private _hold: { lat: number; lng: number } | null = null;
  private _holdHeadingDeg: number | null = null;
  private _latestGpsAccuracyM = 0;
  private _departureFixes = 0;
  private _departureConfirmed = false;
  private _departureTravelM = 0;
  private _departureLastAt = 0;
  private _holdFix: boolean;
  private _realDt: boolean;
  private _cleanInput: boolean;
  private readonly _maxPredictionAgeMs: number;
  private _measurementAtMs = 0;
  private _predictPublish: boolean;
  /** Last position actually published (the step bound is measured from it). */
  private _published: { lat: number; lng: number } | null = null;
  /** Latest speed straight from the platform's GPS (never the filter's own). */
  private _platformSpeed: { v: number; atMs: number } | null = null;
  /**
   * Judges every raw fix against the rider's own recent track: a fix that
   * disagrees with the track is an outlier (spoof), a filter that has drifted
   * from the track is re-acquired instead of staying frozen.
   */
  private _consensus = new FixConsensus();
  /** True when the last raw fix was rejected as an outlier. */
  private _outlierFix = false;
  /** The recent fixes, used to derive a speed when the platform reports none. */
  private _fixHistory: FixSample[] = [];
  /** When the last fix arrived (ms). */
  private _lastFixAt: number | null = null;
  /**
   * MAP_DEBUG_LOG diagnostics only (never read by the filter): the latest raw fix,
   * when the filter last fused one, and the innovation of that fusion.
   */
  private _lastGps: { lat: number; lng: number } | null = null;
  private _lastUpdateAtMs = 0;
  /** Monotonic time of the previous tick (M2.6b-1: real integration step). */
  private _lastTickAt = 0;
  /** M2.6b-2: newest accepted fix time, for stale/duplicate rejection. */
  private _lastFixStampMs = 0;
  /** The last fix came from a mock provider (high-confidence spoof signal). */
  private _mockedFix = false;
  private _lastInnovM = NaN;

  /**
   * The rider's speed from the displacement over the last few seconds, or null
   * when the movement is still inside the fix noise (standing still) or there
   * is not enough history yet.
   */
  private _derivedSpeed(): number | null {
    const window = this._displacementWindow();
    if (!window) return null;
    const noise = Math.max(window.first.accuracyM, window.last.accuracyM, 5);
    // The movement must clearly exceed the fix noise, otherwise this is jitter.
    if (window.distanceM < noise * 2) return null;
    const dt = (window.last.atMs - window.first.atMs) / 1000;
    return window.distanceM / dt;
  }
  private _raw: {
    lat: number;
    lng: number;
    accuracyM: number;
    speedMps: number;
    headingDeg: number;
    atMs: number;
  } | null = null;

  constructor(params: TrackingServiceParams) {
    this._ekf = params.ekf;
    this._sensors = params.sensors;
    this._publisher = params.publisher;
    this._hlc = params.hlc;
    this._tickMs = params.tickMs ?? 1000;
    this._rawGps = params.rawGps ?? false;
    this._ekfInitialized = params.ekfInitialized ?? false;
    this._holdFix = params.holdFix ?? false;
    this._predictPublish = params.predictPublish ?? false;
    this._realDt = params.realDt !== false;
    this._cleanInput = params.cleanInput !== false;
    this._maxPredictionAgeMs = params.maxPredictionAgeMs ?? Infinity;
    this._onMockLocation = params.onMockLocation ?? null;
  }

  private _startPromise?: Promise<boolean>;

  async start(useBackground: boolean = false): Promise<boolean> {
    if (this._running) return true;
    if (this._startPromise) return this._startPromise;

    this._startPromise = this._doStart(useBackground);
    const result = await this._startPromise;
    this._startPromise = undefined;
    return result;
  }

  private async _doStart(useBackground: boolean): Promise<boolean> {
    // Task 2.4 - Request Permissions Flow
    const hasPermission = await requestLocationPermission();
    if (!hasPermission) {
      console.warn('TrackingService start aborted: location permission denied.');
      return false;
    }

    try {
      this._running = true;
      await this._sensors.start({
        onGpsFix: (lat, lng, meta) => {
          // Judge the fix against the rider's own track first. A cell/wifi
          // "fix" is not a measurement, a fix that disagrees with the track is
          // a spoof, and a filter that has lost the track is re-acquired here
          // rather than staying frozen for the rest of the ride.
          // M2.6b-2 input cleaning: a hopeless fix is not a measurement.
          const now = Date.now();
          const stamp = Number.isFinite(meta?.timestampMs) ? meta!.timestampMs! : now;
          if (stamp > now + 1000 || now - stamp > this._maxPredictionAgeMs) return;
          if (this._cleanInput && (now - stamp > MAX_GPS_FIX_AGE_MS || stamp < this._lastFixStampMs)) return;
          // The consensus judges the fix as the platform reported it; the rescue
          // only inflates R for the filter, never the fix's own honesty.
          const consensusAccuracyM = meta?.accuracyM;
          let rescued = false;
          if (this._hasInitialFix && this._cleanInput) {
            const hopeless = meta?.accuracyM != null && meta.accuracyM > MAX_ACCEPT_ACCURACY_M;
            if (hopeless) {
              this._hopeless.push({ lat, lng, accuracyM: meta!.accuracyM ?? 0, atMs: stamp });
              if (this._hopeless.length > GPS_RESCUE_BUFFER) this._hopeless.shift();
              // A rejection streak must not freeze the puck: after 5 s without an
              // accepted fix — or while an already-weak streak continues — fuse the
              // BEST recent fix with an inflated R instead of returning forever.
              const starved = now - this._lastAcceptedAtMs >= GPS_RESCUE_AFTER_MS;
              if (!starved && !this._gpsWeak) return;
              const best = this._hopeless.reduce((a, b) => (b.accuracyM < a.accuracyM ? b : a));
              lat = best.lat;
              lng = best.lng;
              meta = {
                ...meta,
                accuracyM: Math.max(best.accuracyM, GPS_RESCUE_MIN_ACCURACY_M) * GPS_RESCUE_R_MULT,
              };
              this._gpsWeak = true;
              rescued = true;
            }
            if (stamp < this._lastFixStampMs) return; // stale / out of order (equal is fine)
          }
          this._lastFixStampMs = stamp;
          const verdict = this._consensus.push(lat, lng, consensusAccuracyM);
          if (verdict === 'unusable') return;
          if (verdict === 'outlier') {
            this._outlierFix = true;
            return;
          }
          this._outlierFix = false;
          this._hasInitialFix = true;
          this._lastAcceptedAtMs = now;
          this._measurementAtMs = Math.min(now, stamp);
          if (!rescued) {
            this._gpsWeak = false;
            this._hopeless.length = 0;
          }
          // Diagnostics: the raw fix and the innovation of whatever the filter does with it.
          this._lastGps = { lat, lng };
          this._latestGpsAccuracyM = Number.isFinite(meta?.accuracyM) && meta!.accuracyM! > 0
            ? meta!.accuracyM! : 0;
          this._lastInnovM = distanceMeters({ lat: this._ekf.lat, lng: this._ekf.lng }, { lat, lng });

          if (meta?.speedMps != null && Number.isFinite(meta.speedMps)) {
            const v = Math.max(0, meta.speedMps);
            this._platformSpeed = { v, atMs: Date.now() };
            // Speed aiding: the platform's Doppler speed is much better than
            // anything the filter can infer from the track alone.
            if (v <= MAX_PLAUSIBLE_SPEED_MPS) this._ekf.updateSpeed(v, PLATFORM_SPEED_SIGMA_M);
          } else {
            // No platform speed: derive it from the displacement over a few
            // seconds. A one-second baseline cannot tell riding from GPS
            // jitter, so the movement must clearly exceed the fix noise.
            const derived = this._derivedSpeed();
            if (derived != null && derived <= MAX_PLAUSIBLE_SPEED_MPS) {
              this._ekf.updateSpeed(derived, DERIVED_SPEED_SIGMA_M);
            }
          }
          // A long gap in fixes (tunnel, backgrounded app) means the old
          // history is stale — the rider really moved on.
          if (this._lastFixAt != null && Date.now() - this._lastFixAt > TRACK_STALE_MS) {
            this._fixHistory = [];
          }
          this._lastFixAt = Date.now();
          // A mock-provider fix is never fused: the platform itself says it is fake.
          this._mockedFix = meta?.mocked === true;
          if (this._mockedFix) {
            this._outlierFix = true;
            this._onMockLocation?.();
            return;
          }
          this._fixHistory.push({ lat, lng, accuracyM: meta?.accuracyM ?? 0, atMs: Date.now() });
          if (this._fixHistory.length > FIX_HISTORY_SIZE) this._fixHistory.shift();
          this._checkDeparture(lat, lng, meta);
          if (this._rawGps) this._recordRawFix(lat, lng, meta);
          // The first fix positions the filter; only then do subsequent fixes
          // act as measurement updates. This avoids the (0,0) cold-start
          // divergence (huge first innovation → blown-up speed/heading/NIS).
          if (!this._ekfInitialized) {
            this._ekf.initialize(lat, lng, meta?.headingDeg, meta?.accuracyM);
            this._fused = { lat: this._ekf.lat, lng: this._ekf.lng };
            this._ekfInitialized = true;
            this._lastUpdateAtMs = Date.now();
            return;
          }
          // The filter lost the rider: it was restored from a stale save, or
          // it stopped correcting itself after a rejected update. Re-seed it at
          // the rider's real position instead of freezing the whole ride.
          if (this._ekf.spoofFlag || this._consensus.isFilterDrifted(this._ekf.lat, this._ekf.lng)) {
            this._ekf.reacquire(lat, lng, meta?.headingDeg, meta?.accuracyM);
            this._fused = { lat: this._ekf.lat, lng: this._ekf.lng };
            this._lastUpdateAtMs = Date.now();
            return;
          }
          // Zero-velocity update. The 12 m publish hold alone let the filter keep
          // creeping with GPS jitter: every ~12 m it re-anchored, which is how a
          // parked ride recorded 100 m jumps and 467 m of "distance". While still,
          // do not feed the position at all — zero the speed so predict() cannot
          // advance, and keep the publish hold as the outer gate.
          if (this._stillNow() && this._departureFixes === 0) {
            this._ekf.updateSpeed(0, PLATFORM_SPEED_SIGMA_M);
            // M2.3: a still rider's fixes are still measurements. Inflated R keeps
            // the filter anchored without letting jitter drive it, so the release
            // starts from a position that already knows where the bike is.
            if (this._holdFix) {
              const acc = meta?.accuracyM ?? 10;
              this._ekf.update(lat, lng, Math.max(acc * 3, 15));
              this._fused = { lat: this._ekf.lat, lng: this._ekf.lng };
              this._lastUpdateAtMs = Date.now();
            }
          } else {
            this._ekf.update(lat, lng, meta?.accuracyM);
            this._fused = { lat: this._ekf.lat, lng: this._ekf.lng };
            this._lastUpdateAtMs = Date.now();
          }
        }
      }, useBackground);

      this._timer = setInterval(() => this._onTick(), this._tickMs);
      return true;
    } catch (err) {
      console.error('TrackingService start failed:', err);
      this._running = false;
      await this._sensors.stop();
      return false;
    }
  }

  /** Keep the latest raw fix, deriving speed / heading from the previous one when the platform is silent. */
  private _recordRawFix(lat: number, lng: number, meta?: GpsFixMeta): void {
    const atMs = Date.now();
    const prev = this._raw;
    let speedMps = meta?.speedMps ?? 0;
    let headingDeg = meta?.headingDeg ?? 0;
    if (prev) {
      const dt = Math.max((atMs - prev.atMs) / 1000, 0.001);
      const dNorth = (lat - prev.lat) * METERS_PER_DEG_LAT;
      const dEast = (lng - prev.lng) * METERS_PER_DEG_LAT * Math.cos((lat * Math.PI) / 180);
      const dist = Math.hypot(dNorth, dEast);
      if (meta?.speedMps == null) speedMps = dist / dt;
      if (meta?.headingDeg == null && dist > 1) {
        headingDeg = (Math.atan2(dEast, dNorth) * 180) / Math.PI;
        if (headingDeg < 0) headingDeg += 360;
      }
    }
    // A negative platform value means "unknown", not "facing west".
    if (headingDeg < 0) headingDeg += 360;
    this._raw = {
      lat,
      lng,
      accuracyM: meta?.accuracyM != null && Number.isFinite(meta.accuracyM) ? meta.accuracyM : 20,
      speedMps: Math.max(0, speedMps),
      headingDeg,
      atMs,
    };
  }

  private _onTick(): void {
    mark('ekf-tick');
    if (!this._hasInitialFix) {
      return;
    }

    // M2.6b-1: integrate over the REAL elapsed time, not the nominal interval.
    // Timers drift and Android throttles a backgrounded app to ~20 s per tick; a
    // hard-coded 1.0 s made the filter under-predict by that factor. Clamped to
    // [0.2, 2.0] s so one late tick cannot fling the state.
    const nowMs = Date.now();
    // Item 0 escape hatch: `tracking.realDt` OFF restores the nominal interval.
    const dt = this._realDt
      ? Math.min(MAX_TICK_DT_S, Math.max(MIN_TICK_DT_S, this._lastTickAt ? (nowMs - this._lastTickAt) / 1000 : this._tickMs / 1000))
      : this._tickMs / 1000;
    this._lastTickAt = nowMs;

    // Pull downsampled IMU data from SensorStream
    const imuSample = this._sensors.popImuSample();
    // Drain the sensor window but don't advance the filter or stamp a prediction
    // as a new location during GPS loss. The map and crew can now age the fix.
    if (nowMs - this._measurementAtMs > this._maxPredictionAgeMs) return;

    // Track fusion health honestly: a missing IMU sample degrades the filter to
    // GPS-only constant-velocity prediction — it is never substituted with a
    // zero measurement, so the EKF is not fed fabricated acceleration.
    if (imuSample) {
      this._imuMissingTicks = 0;
    } else {
      this._imuMissingTicks++;
    }

    // Raw-GPS mode: no prediction, no fusion. Skip both so the published fix is
    // exactly what the hardware reported (EKF.update still runs from the fix).
    const still = this._stillNow();
    // C1: never extrapolate while the stationary hold is engaged or while the
    // rider is braking hard — both would push the published point past the rider.
    // Keep the public anchor fixed while testing departure, but let the filter
    // track candidate movement so a confirmed launch does not start metres behind.
    const holdEngaged = (this._hold != null || still) && this._departureFixes === 0;
    const braking = (imuSample?.accelForward ?? 0) < PRED_DECEL_CUTOFF_MPS2;
    if (!this._rawGps && !holdEngaged && !braking) {
      if (!imuSample) {
        // C1: advance to publish time using the filter's own speed and heading.
        // No acceleration is invented (0, 0), so this is exactly the motion model
        // the filter already believes; a still rider has speed 0 (ZUPT) and
        // cannot creep. Flag-gated because the module tests pin the no-predict
        // contract for the default configuration.
        if (this._predictPublish) {
          // C1: advance with the platform's CURRENT Doppler speed when it is fresh.
          // The filter's own speed lags a launch by several m/s (K = 0.5 at 1 Hz),
          // and integrating that lag for a whole second is what left the no-IMU
          // published point 8-13 m behind through S13. Passing the acceleration
          // that lands on the measured speed keeps the trapezoid integration
          // physical: position advances by the average of the two speeds.
          const fresh =
            this._platformSpeed != null && Date.now() - this._platformSpeed.atMs <= PLATFORM_SPEED_MAX_AGE_MS;
          const accel = fresh ? (this._platformSpeed!.v - this._ekf.speed) / Math.max(0.2, dt) : 0;
          this._ekf.predict(dt, accel, 0);
        }
      } else {
        // accelForward is null when the GPS bearing is unknown: fall back to a
        // GPS-only constant-velocity prediction rather than inventing data.
        // headingRate is the world-frame gyro yaw rate (valid in any orientation).
        // While standing still neither IMU noise may move the filter.
        this._ekf.predict(dt, still ? 0 : (imuSample.accelForward ?? 0), still ? 0 : imuSample.headingRate);
      }
    }
    // Zero-velocity update: a still rider's speed must stay 0, or the next
    // predictions creep away from the anchor.
    if (!this._rawGps && still && this._departureFixes === 0) this._ekf.speed = 0;

    // Advance HLC then immediately persist so restart-recovery always has latest state.
    const timestampHlc = this._hlc.now();
    persistHlc(this._hlc);

    // Task 8.2: Persist EKF state so it can be resumed on cold start.
    if (!this._rawGps) persistEkf(this._ekf);

    const payload: VerifiedLocationPayload = this._rawGps && this._raw
      ? {
          timestampHlc,
          lat: this._raw.lat,
          lng: this._raw.lng,
          speedMps: this._raw.speedMps,
          headingDeg: this._raw.headingDeg,
          // Anti-spoof metadata always comes from the EKF update that ran on this
          // fix — even when the published coordinate is the raw hardware fix.
          // Never publish a hardcoded placeholder here.
          spoofFlag: this._spoofFlag(),
          nisScore: this._ekf.nisScore,
          accuracyM: this._raw.accuracyM,
        }
      : {
          timestampHlc,
          lat: this._ekf.lat,
          lng: this._ekf.lng,
          speedMps: this._ekf.speed,
          headingDeg: this._ekf.heading,
          spoofFlag: this._spoofFlag(),
          nisScore: this._ekf.nisScore,
          accuracyM: this._ekf.accuracyM,
        };
    // MAP_DEBUG_LOG: record the published (filtered) fix, then publish it unchanged.
    // The covariance alone assumes independent unbiased measurements. Urban GPS
    // errors are often correlated, so repeated samples can make that estimate
    // unrealistically precise. Never claim better accuracy than the latest fix.
    if (!this._rawGps && this._latestGpsAccuracyM > 0) {
      payload.accuracyM = Math.max(payload.accuracyM, this._latestGpsAccuracyM);
    }
    const { payload: heldPayload, held } = this._holdStill(payload);
    this._lastHeld = held;
    const published = this._boundStep(heldPayload);
    pushTick({
      tMs: Date.now(),
      lat: published.lat,
      lng: published.lng,
      speedMps: published.speedMps,
      headingDeg: published.headingDeg,
      accuracyM: published.accuracyM,
      nisScore: published.nisScore,
      held,
      stillReason: this._stillReason() ?? 'moving',
      updated: Date.now() - this._lastUpdateAtMs <= this._tickMs,
      innovM: this._lastInnovM,
      spoof: this._spoofFlag(),
      rawLat: this._lastGps?.lat ?? NaN,
      rawLng: this._lastGps?.lng ?? NaN,
    });
    this._publisher.publish(published);
  }

  /**
   * True when the rider's last fix was suspicious: either the consensus gate
   * rejected it as an outlier, or the EKF's own detector is still flagged.
   */
  private _spoofFlag(): boolean {
    return this._mockedFix || this._outlierFix || this._ekf.spoofFlag;
  }

  /**
   * Stationary hold: freezes the published fix while the rider is not moving,
   * so the avatar stands still on every crew member's map instead of wandering
   * with GPS jitter and filter creep.
   *
   * Stillness is judged from the rider's own displacement against the fix
   * noise (and the platform's Doppler speed when it is available). It must
   * NOT be judged from the filter's speed: a filter that has lost track
   * reports 0, and a device that reports no Doppler speed made the app
   * believe the rider never moved — which pinned the published position to the
   * start of the ride for the whole ride.
   */
  /** Why the rider counts as still, or null when moving. (Diagnostics + the gate.) */
  private _stillReason(): 'platformSpeed' | 'window' | null {
    // Once parked, a single noisy speed or a displaced fix is not proof of a
    // departure. Keep the anchor until independent fixes show real movement.
    if (this._hold && this._holdFix && !this._rawGps) return this._departureConfirmed ? null : 'window';
    const fresh =
      this._platformSpeed != null && Date.now() - this._platformSpeed.atMs <= PLATFORM_SPEED_MAX_AGE_MS;
    // A fresh platform (Doppler) speed settles it BOTH ways. A parked phone reports
    // ~0 m/s; GPS displacement in the same second can be 60-85 m of multipath noise,
    // which used to veto "still" and let the filter follow that noise for hours.
    if (fresh) return this._platformSpeed!.v < STILL_SPEED_MPS ? 'platformSpeed' : null;

    // No fresh speed: has the rider actually moved beyond the fix noise?
    const window = this._displacementWindow();
    if (window) {
      const noise = Math.max(window.first.accuracyM, window.last.accuracyM, 5);
      return window.distanceM < noise * 2 ? 'window' : null;
    }
    // Nothing to judge with: do not claim the rider is standing still.
    return null;
  }

  private _stillNow(): boolean {
    return this._stillReason() != null;
  }

  private _checkDeparture(lat: number, lng: number, meta?: GpsFixMeta): void {
    if (!this._hold || !this._holdFix || this._rawGps) return;
    const speed = meta?.speedMps;
    const hasSpeed = speed != null && Number.isFinite(speed) && speed >= 0;
    if (hasSpeed) {
      const now = Date.now();
      if (speed >= DEPARTURE_SPEED_MPS && speed <= MAX_PLAUSIBLE_SPEED_MPS) {
        const dt = this._departureLastAt ? Math.min(3, Math.max(0, (now - this._departureLastAt) / 1000)) : 1;
        this._departureTravelM += speed * dt;
        this._departureLastAt = now;
        this._departureFixes++;
      } else {
        this._departureFixes = 0;
        this._departureTravelM = 0;
        this._departureLastAt = 0;
      }
      const accuracy = Number.isFinite(meta?.accuracyM) ? Math.max(0, meta!.accuracyM!) : 20;
      const displacement = distanceMeters(this._hold, { lat, lng });
      const enoughFixes = this._departureFixes >= DEPARTURE_FIXES || (speed >= 3 && this._departureFixes >= 2);
      const minDisplacement = speed >= 3 ? Math.max(5, accuracy) : Math.max(STILL_RADIUS_M, accuracy * 1.5);
      const recent = this._fixHistory.slice(-3);
      const progress = recent.length === 3 ? distanceMeters(recent[0], recent[2]) : 0;
      const path = recent.length === 3 ? distanceMeters(recent[0], recent[1]) + distanceMeters(recent[1], recent[2]) : 0;
      const consistent = progress >= Math.max(3, Math.min(8, accuracy * 0.5)) && path > 0 && progress / path >= 0.55;
      if (enoughFixes && consistent && displacement > minDisplacement &&
          displacement <= this._departureTravelM * 2 + accuracy * 2) {
        this._departureConfirmed = true;
      }
      return;
    }
    this._departureFixes = 0;
    this._departureTravelM = 0;
    this._departureLastAt = 0;
    // Without platform speed, require a sustained, mostly directional track
    // exceeding the reported uncertainty, rather than a single GPS jump.
    const h = this._fixHistory;
    if (h.length < 4) return;
    const recent = h.slice(-4);
    const first = recent[0];
    const last = recent[recent.length - 1];
    const elapsed = (last.atMs - first.atMs) / 1000;
    const displacement = distanceMeters(first, last);
    const path = recent.slice(1).reduce((sum, point, i) => sum + distanceMeters(recent[i], point), 0);
    const noise = Math.max(5, ...recent.map((point) => point.accuracyM));
    if (elapsed >= 2 && displacement > noise * 2 && displacement / elapsed >= DEPARTURE_SPEED_MPS &&
        path > 0 && displacement / path >= 0.8) {
      this._departureConfirmed = true;
    }
  }

  /**
   * The displacement of the rider over the recent window, or null when there
   * is not enough history (or not enough time) to judge it.
   */
  private _displacementWindow(): { first: FixSample; last: FixSample; distanceM: number } | null {
    const history = this._fixHistory;
    if (history.length < 2) return null;
    const last = history[history.length - 1];
    let first = history[0];
    for (const f of history) {
      if (last.atMs - f.atMs <= SPEED_WINDOW_MS) {
        first = f;
        break;
      }
    }
    const dt = (last.atMs - first.atMs) / 1000;
    if (dt < MIN_SPEED_BASELINE_S) return null;
    return { first, last, distanceM: distanceMeters(first, last) };
  }

  private _holdStill(p: VerifiedLocationPayload): { payload: VerifiedLocationPayload; held: boolean } {
    if (!Number.isFinite(p.lat) || !Number.isFinite(p.lng)) return { payload: p, held: false };
    const still = this._stillNow();
    const anchorToRawM = this._lastGps && this._hold ? distanceMeters(this._hold, this._lastGps) : NaN;
    const ekfToRawM = this._lastGps
      ? distanceMeters({ lat: this._ekf.lat, lng: this._ekf.lng }, this._lastGps)
      : NaN;

    if (this._hold) {
      const radius = Math.max(STILL_RADIUS_M, (Number.isFinite(p.accuracyM) ? p.accuracyM : 0) * 1.5);
      if (still && (this._holdFix && !this._rawGps || distanceMeters(this._hold, p) <= radius)) {
        // `held` is what MAP_DEBUG_LOG reports: this fix was replaced by the frozen one.
        return { payload: { ...p, lat: this._hold.lat, lng: this._hold.lng, speedMps: 0,
          headingDeg: this._holdHeadingDeg ?? p.headingDeg }, held: true };
      }
      pushHold({
        tMs: Date.now(),
        kind: 'hold-release',
        reason: still ? 'outside-radius' : 'still=false',
        anchorToRawM,
        ekfToRawM,
        still,
      });
      this._hold = null; // a real move — follow the filter again
      this._holdHeadingDeg = null;
      this._departureFixes = 0;
      this._departureConfirmed = false;
      this._departureTravelM = 0;
      this._departureLastAt = 0;
    }
    if (this._hold) return { payload: p, held: false };
    if (still) {
      // C1: anchor at the last FUSED position, not at the predicted one — a
      // prediction made before the rider stopped must not freeze into the hold.
      const anchor =
        this._fused && Number.isFinite(this._fused.lat) && Number.isFinite(this._fused.lng)
          ? this._fused
          : { lat: p.lat, lng: p.lng };
      this._hold = { lat: anchor.lat, lng: anchor.lng };
      this._holdHeadingDeg = Number.isFinite(p.headingDeg) ? p.headingDeg : null;
      pushHold({
        tMs: Date.now(),
        kind: 'hold-start',
        reason: this._stillReason() ?? 'still',
        anchorToRawM: this._lastGps ? distanceMeters(this._hold, this._lastGps) : NaN,
        ekfToRawM,
        still,
      });
    }
    return { payload: p, held: false };
  }

  /**
   * M2.5-G7: the published position may never jump further than the rider could
   * have travelled in one tick (`max(speed x dt x 1.5, 4 m)`). This bounds BOTH
   * the hold release and the filter re-seeding after a spoof/drift reacquire —
   * the two paths that produced the 33-57 m single-tick jumps.
   */
  private _boundStep(p: VerifiedLocationPayload): VerifiedLocationPayload {
    if (!this._holdFix) return p;
    if (!Number.isFinite(p.lat) || !Number.isFinite(p.lng)) return p;
    if (!this._published) {
      this._published = { lat: p.lat, lng: p.lng };
      return p;
    }
    // The allowance uses the rider's ACTUAL speed: the filter's own speed lags a
    // stop, which is how a 22 m step slipped through at 0 m/s.
    const fresh = this._platformSpeed != null && Date.now() - this._platformSpeed.atMs <= PLATFORM_SPEED_MAX_AGE_MS;
    const speed = fresh ? Math.min(p.speedMps, this._platformSpeed!.v) : p.speedMps;
    const maxStep = Math.max(speed * (this._tickMs / 1000) * 1.5, 4);
    const d = distanceMeters(this._published, p);
    if (d <= maxStep) {
      this._published = { lat: p.lat, lng: p.lng };
      return p;
    }
    // G6: only a FORWARD step is capped. A correction back toward the rider —
    // or any step that is not along the current heading — must be allowed to
    // complete, otherwise an overshoot created by one prediction can never be
    // corrected: it is re-capped every tick and the puck ratchets ahead (measured
    // 15 m ahead of a stopped rider in S3).
    const headingRad = (p.headingDeg * Math.PI) / 180;
    const forward = (p.lat - this._published.lat) * Math.cos(headingRad) + (p.lng - this._published.lng) * Math.sin(headingRad) * Math.cos((p.lat * Math.PI) / 180);
    if (forward <= 0) {
      this._published = { lat: p.lat, lng: p.lng };
      return p;
    }
    const k = maxStep / d;
    this._published = {
      lat: this._published.lat + (p.lat - this._published.lat) * k,
      lng: this._published.lng + (p.lng - this._published.lng) * k,
    };
    return { ...p, lat: this._published.lat, lng: this._published.lng };
  }

  /**
   * True when IMU fusion has been unavailable for several consecutive ticks, so
   * the filter is running GPS-only. Reported honestly rather than masked by a
   * fabricated zero-acceleration sample.
   */
  /** E2: was the last published tick replaced by the stationary hold? */
  get lastHeld(): boolean {
    return this._lastHeld;
  }

  /** Item 1: the last accepted fix came from a rescued (hopeless-accuracy) streak. */
  get gpsWeak(): boolean {
    return this._gpsWeak;
  }

  get imuDegraded(): boolean {
    return this._imuMissingTicks >= IMU_DEGRADED_TICKS;
  }

  async stop(): Promise<void> {
    if (this._timer) {
      clearInterval(this._timer);
      this._timer = undefined;
    }
    await this._sensors.stop();
    this._running = false;
    this._hasInitialFix = false;
    this._hopeless = [];
    this._lastAcceptedAtMs = 0;
    this._measurementAtMs = 0;
    this._lastFixStampMs = 0;
    this._gpsWeak = false;
    this._imuMissingTicks = 0;
    this._hold = null;
    this._holdHeadingDeg = null;
    this._latestGpsAccuracyM = 0;
    this._departureFixes = 0;
    this._departureConfirmed = false;
    this._departureTravelM = 0;
    this._departureLastAt = 0;
    this._published = null;
    this._platformSpeed = null;
    this._consensus.reset();
    this._outlierFix = false;
    this._fixHistory = [];
    this._lastFixAt = null;
    this._lastTickAt = 0;
  }
}
