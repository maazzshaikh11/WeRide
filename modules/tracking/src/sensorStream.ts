/**
 * Sensor stream wrapper for GPS and IMU.
 *
 * IMU processing is attitude-aware (see ./attitude.ts):
 * a quaternion complementary filter fuses gyro + accelerometer to track
 * device orientation. Gravity is removed in the device frame, the residual
 * linear acceleration is rotated to the world frame (ENU) and projected
 * onto the GPS course-over-ground bearing to yield forward acceleration.
 * The gyro yaw rate is likewise expressed in the world frame and
 * sign-corrected for compass headings.
 *
 * When no GPS bearing is available (stationary / no fixes yet),
 * accelForward is null — meaning "unknown", NOT zero — so the EKF runs a
 * GPS-only constant-velocity prediction instead of inventing acceleration.
 *
 * Accelerometer units differ by platform (g on iOS, m/s² on Android). The
 * caller supplies `accelScale` (see accelUnits.ts) so this class stays free of
 * a React Native import and remains unit-testable on Node.
 */
import { AttitudeEstimator, Vec3 } from './attitude';
import { pushRawFix } from './debugTrace';

// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore unresolved when compiled from app context (deps live in module node_modules)
import Geolocation from 'react-native-geolocation-service';
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore unresolved when compiled from app context (deps live in module node_modules)
import { accelerometer, gyroscope, setUpdateIntervalForType } from 'react-native-sensors';

export interface SensorDataCallbacks {
  /**
   * @param meta Raw GPS quality when the platform reports it. Optional so that
   *   existing callers and tests that only need a coordinate keep working.
   */
  onGpsFix: (lat: number, lng: number, meta?: GpsFixMeta) => void;
}

/** Raw GPS fix quality, straight from the platform (never fabricated). */
export interface GpsFixMeta {
  accuracyM?: number;
  /** Time the platform measured the fix, in Unix milliseconds. */
  timestampMs?: number;
  speedMps?: number;
  headingDeg?: number;
  /** Android: the platform says this fix came from a mock provider. */
  mocked?: boolean;
}

export interface SensorStreamOptions {
  /**
   * Multiplier applied to raw accelerometer samples so the attitude filter
   * receives m/s². 1 for Android (already m/s²), STANDARD_GRAVITY for iOS (g).
   * Defaults to 1 (the m/s² platform) when omitted.
   */
  accelScale?: number;
}

export interface ImuSample {
  /**
   * Forward acceleration in m/s² along the GPS course-over-ground bearing,
   * or null when unknown (no bearing yet). Null means "GPS-only prediction",
   * never "zero acceleration".
   */
  accelForward: number | null;
  /** World-frame yaw rate in compass-heading degrees per second. */
  headingRate: number;
}

const METERS_PER_DEG_LAT = 111320;
/** Minimum GPS displacement (m) before the course-over-ground bearing updates. */
const BEARING_MIN_DISPLACEMENT_M = 3;
/** Bearing older than this (ms) is treated as unknown. */
const BEARING_MAX_AGE_MS = 10_000;

export class SensorStream {
  private _gpsWatch?: number;
  private _bgGpsActive = false;
  private _accelSub?: { unsubscribe: () => void };
  private _gyroSub?: { unsubscribe: () => void };

  // Attitude estimator: gyro+accel → device orientation (device→world).
  private _attitude = new AttitudeEstimator();

  // O(1) aggregation accumulators (raw accel averaged over the tick window)
  private _accelSumX = 0;
  private _accelSumY = 0;
  private _accelSumZ = 0;
  private _accelCount = 0;

  // Latest gyro sample + timestamp, for pairing with accel callbacks.
  private _latestGyro: Vec3 | null = null;
  private _lastAccelAtSec = 0;

  /** Multiplier converting raw accel samples to m/s² (see accelUnits.ts). */
  private _accelScale: number;

  // GPS course-over-ground bearing (radians, clockwise from north).
  private _lastGps: { lat: number; lng: number } | null = null;
  private _bearingRad: number | null = null;
  private _bearingAtMs = 0;

  constructor(options: SensorStreamOptions = {}) {
    const scale = options.accelScale ?? 1;
    // Reject a non-finite/non-positive scale rather than silently producing NaN
    // accelerations. Fall back to 1 (m/s²) and let the caller fix the value.
    this._accelScale = Number.isFinite(scale) && scale > 0 ? scale : 1;
  }

  /**
   * Starts the sensor stream.
   * @param callbacks Callback for GPS fixes.
   * @param useBackground If true, uses background geolocation. If background is unavailable, it will throw an error rather than silently fallback.
   */
  async start(callbacks: SensorDataCallbacks, useBackground: boolean = false): Promise<void> {
    if (this._gpsWatch != null || this._bgGpsActive) {
      // Prevent duplicate start
      return;
    }

    // Background GPS runs on the same free watch as the foreground path.
    //
    // It used to call Transistor's BackgroundGeolocation for the background case, but that is a
    // paid SDK: it works unlicensed in DEBUG builds only and, in a RELEASE build without a
    // purchased key, it fails license validation and terminates the process (the app "closed"
    // when a ride was joined). The app's own foreground service (RideService, FGS type=location)
    // keeps the process alive instead, so the watch keeps delivering fixes.
    // shortcut: JS timers are suspended while the app is backgrounded, so live positions can
    // lag while the screen is off — move location capture into RideService.kt to fix that.
    this._gpsWatch = Geolocation.watchPosition(
      (pos: any) => {
        this._handleGpsFix(pos.coords.latitude, pos.coords.longitude, callbacks, {
          accuracyM: pos.coords.accuracy ?? undefined,
          timestampMs: typeof pos.timestamp === 'number' ? pos.timestamp : undefined,
          speedMps: pos.coords.speed ?? undefined,
          headingDeg: pos.coords.heading ?? undefined,
          // react-native-geolocation-service surfaces the platform flag here.
          mocked: pos.mocked === true || pos.coords?.mocked === true,
        });
      },
      (err: any) => console.warn('GPS error', err),
      { enableHighAccuracy: true, distanceFilter: 0, interval: 1000, fastestInterval: 500 }
    );
    if (useBackground) {
      this._bgGpsActive = true;
    }

    // 10 Hz sensor collection (unit is milliseconds; 0 = fastest, which
    // triggers HIGH_SAMPLING_RATE_SENSORS SecurityException on Android 12+).
    setUpdateIntervalForType('accelerometer', 100);
    setUpdateIntervalForType('gyroscope', 100);

    if (!this._accelSub) {
      this._accelSub = accelerometer.subscribe(({ x, y, z }: { x: number, y: number, z: number }) => {
        // Normalise platform units to m/s² before the attitude filter and the
        // aggregation accumulators see them (iOS reports g, Android m/s²).
        const ax = x * this._accelScale;
        const ay = y * this._accelScale;
        const az = z * this._accelScale;

        const nowSec = Date.now() / 1000;
        const dt = this._lastAccelAtSec > 0
          ? Math.min(Math.max(nowSec - this._lastAccelAtSec, 0.001), 0.5)
          : 0.1;
        this._lastAccelAtSec = nowSec;

        // Feed the attitude filter with the latest gyro sample.
        if (this._latestGyro) {
          this._attitude.update(this._latestGyro, { x: ax, y: ay, z: az }, dt);
        }

        this._accelSumX += ax;
        this._accelSumY += ay;
        this._accelSumZ += az;
        this._accelCount++;
      }, (err: unknown) => {
        console.warn('[sensorStream] accelerometer unavailable:', err);
      });
    }

    if (!this._gyroSub) {
      this._gyroSub = gyroscope.subscribe(({ x, y, z }: { x: number, y: number, z: number }) => {
        this._latestGyro = { x, y, z };
      }, (err: unknown) => {
        // Budget Android phones have no gyroscope and the library reports that
        // through the error channel; unhandled, it is fatal in a release build.
        console.warn('[sensorStream] gyroscope unavailable:', err);
      });
    }
  }

  /**
   * Records a GPS fix: updates the course-over-ground bearing when the
   * device has moved enough, then forwards the fix to the caller.
   */
  private _handleGpsFix(lat: number, lng: number, callbacks: SensorDataCallbacks, meta?: GpsFixMeta): void {
    // MAP_DEBUG_LOG: the raw hardware fix, before any fusion (no-op unless enabled).
    pushRawFix({
      tMs: Date.now(),
      lat,
      lng,
      accuracyM: meta?.accuracyM ?? NaN,
      speedMps: meta?.speedMps ?? NaN,
      headingDeg: meta?.headingDeg ?? NaN,
    });
    const prev = this._lastGps;
    this._lastGps = { lat, lng };
    if (prev) {
      const dNorth = (lat - prev.lat) * METERS_PER_DEG_LAT;
      const dEast = (lng - prev.lng) * METERS_PER_DEG_LAT * Math.cos((lat * Math.PI) / 180);
      if (Math.hypot(dNorth, dEast) >= BEARING_MIN_DISPLACEMENT_M) {
        // atan2(east, north): radians clockwise from north.
        this._bearingRad = Math.atan2(dEast, dNorth);
        this._bearingAtMs = Date.now();
      }
    }
    callbacks.onGpsFix(lat, lng, meta);
  }

  /** Current course-over-ground bearing, or null when unknown/stale. */
  private _currentBearingRad(): number | null {
    if (this._bearingRad == null) return null;
    if (Date.now() - this._bearingAtMs > BEARING_MAX_AGE_MS) return null;
    return this._bearingRad;
  }

  /**
   * Returns the aggregated IMU sample since the last call, or null if no samples arrived.
   * Resets the aggregation window.
   */
  popImuSample(): ImuSample | null {
    if (this._accelCount === 0 || this._latestGyro == null) {
      // If we didn't get any samples, return null to avoid fabricating data.
      // Reset accumulators to prevent stale data from leaking into the next window.
      this._resetAccumulators();
      return null;
    }

    const avgAccel: Vec3 = {
      x: this._accelSumX / this._accelCount,
      y: this._accelSumY / this._accelCount,
      z: this._accelSumZ / this._accelCount,
    };
    // World-frame yaw rate, sign-corrected for compass headings.
    const headingRate = this._attitude.worldYawRateDegPerSec(this._latestGyro);
    // Forward accel along GPS bearing; null when the bearing is unknown
    // (caller runs GPS-only constant-velocity prediction in that case).
    const accelForward = this._attitude.forwardAccel(avgAccel, this._currentBearingRad());

    this._resetAccumulators();

    return { accelForward, headingRate };
  }

  private _resetAccumulators(): void {
    this._accelSumX = 0;
    this._accelSumY = 0;
    this._accelSumZ = 0;
    this._accelCount = 0;
  }

  async stop(): Promise<void> {
    if (this._gpsWatch != null) {
      Geolocation.clearWatch(this._gpsWatch);
      this._gpsWatch = undefined;
    }

    // The background path shares the foreground watch now (see start()).
    this._bgGpsActive = false;

    if (this._accelSub) {
      this._accelSub.unsubscribe();
      this._accelSub = undefined;
    }
    if (this._gyroSub) {
      this._gyroSub.unsubscribe();
      this._gyroSub = undefined;
    }

    // Reset aggregation + estimator state on stop
    this._resetAccumulators();
    this._latestGyro = null;
    this._lastAccelAtSec = 0;
    this._attitude = new AttitudeEstimator();
    this._lastGps = null;
    this._bearingRad = null;
    this._bearingAtMs = 0;
  }
}
