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
}

const METERS_PER_DEG_LAT = 111320;

/**
 * Consecutive ticks without an IMU sample after which fusion is considered
 * degraded (GPS-only velocity prediction). Exposed via `imuDegraded` so the UI
 * can be honest; the service never fabricates an IMU reading to fill the gap.
 */
const IMU_DEGRADED_TICKS = 5;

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
  private _imuMissingTicks = 0;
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
          this._hasInitialFix = true;
          if (this._rawGps) this._recordRawFix(lat, lng, meta);
          // The first fix positions the filter; only then do subsequent fixes
          // act as measurement updates. This avoids the (0,0) cold-start
          // divergence (huge first innovation → blown-up speed/heading/NIS).
          if (!this._ekfInitialized) {
            this._ekf.initialize(lat, lng, meta?.headingDeg);
            this._ekfInitialized = true;
          } else {
            this._ekf.update(lat, lng);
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
    if (!this._hasInitialFix) {
      return;
    }

    // Calculate dt from tick interval
    const dt = this._tickMs / 1000.0;

    // Pull downsampled IMU data from SensorStream
    const imuSample = this._sensors.popImuSample();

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
    if (!this._rawGps) {
      if (imuSample) {
        // accelForward is null when the GPS bearing is unknown: fall back to a
        // GPS-only constant-velocity prediction rather than inventing data.
        // headingRate is the world-frame gyro yaw rate (valid in any orientation).
        this._ekf.predict(dt, imuSample.accelForward ?? 0, imuSample.headingRate);
      }
    }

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
          spoofFlag: this._ekf.spoofFlag,
          nisScore: this._ekf.nisScore,
          accuracyM: this._raw.accuracyM,
        }
      : {
          timestampHlc,
          lat: this._ekf.lat,
          lng: this._ekf.lng,
          speedMps: this._ekf.speed,
          headingDeg: this._ekf.heading,
          spoofFlag: this._ekf.spoofFlag,
          nisScore: this._ekf.nisScore,
          accuracyM: this._ekf.accuracyM,
        };
    this._publisher.publish(payload);
  }

  /**
   * True when IMU fusion has been unavailable for several consecutive ticks, so
   * the filter is running GPS-only. Reported honestly rather than masked by a
   * fabricated zero-acceleration sample.
   */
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
    this._imuMissingTicks = 0;
  }
}
