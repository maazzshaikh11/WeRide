import { TrackingService } from '../src/trackingService';
import { Ekf } from '../src/ekf';
import { SensorStream, ImuSample } from '../src/sensorStream';
import { LocationPublisher } from '../src/locationPublisher';
import { requestLocationPermission } from '../src/permissions';
import { HLC } from '@hazard/hlc/hlc';

// Mock dependencies
jest.mock('../src/permissions', () => ({
  requestLocationPermission: jest.fn(),
}));

jest.mock('react-native-geolocation-service', () => ({}), { virtual: true });
jest.mock('react-native-background-geolocation', () => ({}), { virtual: true });
jest.mock('react-native-sensors', () => ({}), { virtual: true });
jest.mock('socket.io-client', () => ({}), { virtual: true });
jest.mock('@react-native-firebase/firestore', () => ({}), { virtual: true });
jest.mock('react-native', () => ({
  Platform: { OS: 'ios' },
  PermissionsAndroid: { request: jest.fn(), RESULTS: { GRANTED: 'granted' } }
}), { virtual: true });

// Mock hlcStore so TrackingService.persistHlc() is a no-op in these tests.
// HLC persistence correctness is verified in hlcStore.test.ts.
jest.mock('../src/ekfStore', () => ({
  persistEkf: jest.fn(),
  loadEkfState: jest.fn(),
}));

jest.mock('../src/hlcStore', () => ({
  persistHlc: jest.fn(),
  loadHlc: jest.fn(),
  HLC_MMKV_KEY: 'hlc_state',
  _resetMmkvForTest: jest.fn(),
}));

jest.mock('../src/ekf');
jest.mock('../src/sensorStream');
jest.mock('../src/locationPublisher');

describe('TrackingService', () => {
  let ekf: jest.Mocked<Ekf>;
  let sensors: jest.Mocked<SensorStream>;
  let publisher: jest.Mocked<LocationPublisher>;
  let hlc: HLC;
  let service: TrackingService;

  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();

    ekf = new Ekf({ lat: 0, lng: 0, speed: 0, heading: 0, r: [0, 0, 0, 0] }) as jest.Mocked<Ekf>;
    sensors = new SensorStream() as jest.Mocked<SensorStream>;
    publisher = new LocationPublisher({ socket: {} as any, riderId: 'user1', groupId: 'group1' }) as jest.Mocked<LocationPublisher>;
    hlc = HLC.fresh();

    service = new TrackingService({ ekf, sensors, publisher, hlc, tickMs: 1000 });
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  describe('Permissions and Startup', () => {
    it('aborts start if permission is denied', async () => {
      (requestLocationPermission as jest.Mock).mockResolvedValue(false);

      const result = await service.start();

      expect(result).toBe(false);
      expect(sensors.start).not.toHaveBeenCalled();
    });

    it('starts successfully if permission granted', async () => {
      (requestLocationPermission as jest.Mock).mockResolvedValue(true);

      const result = await service.start();
      expect(result).toBe(true);
      expect(sensors.start).toHaveBeenCalled();
    });

    it('handles concurrent start() calls gracefully', async () => {
      (requestLocationPermission as jest.Mock).mockResolvedValue(true);

      // Fire two start calls concurrently without awaiting the first
      const p1 = service.start();
      const p2 = service.start();

      const [r1, r2] = await Promise.all([p1, p2]);

      expect(r1).toBe(true);
      expect(r2).toBe(true);

      // Should only initialize sensors once
      expect(sensors.start).toHaveBeenCalledTimes(1);
      expect(requestLocationPermission).toHaveBeenCalledTimes(1);
    });

    it('cleans up sensors if start fails after partial initialization', async () => {
      (requestLocationPermission as jest.Mock).mockResolvedValue(true);
      sensors.start.mockRejectedValue(new Error('Simulated start failure'));

      const result = await service.start();

      expect(result).toBe(false);
      expect(sensors.start).toHaveBeenCalledTimes(1);
      // Ensure stop is called in the failure path
      expect(sensors.stop).toHaveBeenCalledTimes(1);
    });

    it('start twice is idempotent', async () => {
      (requestLocationPermission as jest.Mock).mockResolvedValue(true);

      await service.start();
      await service.start();

      expect(requestLocationPermission).toHaveBeenCalledTimes(1);
      expect(sensors.start).toHaveBeenCalledTimes(1);
    });
  });

  describe('Initial Fix Guard', () => {
    it('does not publish or predict on tick if no GPS fix has been received', async () => {
      (requestLocationPermission as jest.Mock).mockResolvedValue(true);
      await service.start();

      jest.advanceTimersByTime(1000);

      expect(ekf.predict).not.toHaveBeenCalled();
      expect(publisher.publish).not.toHaveBeenCalled();
    });
  });

  describe('Lifecycle and Ticks', () => {
    beforeEach(async () => {
      (requestLocationPermission as jest.Mock).mockResolvedValue(true);
      await service.start();

      // Simulate initial GPS fix so hasInitialFix becomes true
      const onGpsFix = sensors.start.mock.calls[0][0].onGpsFix;
      onGpsFix(37.7749, -122.4194);
    });

    it('skips ekf.predict on tick if no IMU data', () => {
      sensors.popImuSample.mockReturnValue(null);

      jest.advanceTimersByTime(1000);

      expect(ekf.predict).not.toHaveBeenCalled();
      expect(publisher.publish).toHaveBeenCalled();

      const { persistEkf } = require('../src/ekfStore');
      expect(persistEkf).toHaveBeenCalledWith(ekf);
    });

    it('calls ekf.predict on tick with downsampled IMU data', () => {
      // headingRate arrives in compass-heading degrees per second already
      // (SensorStream converts from the world-frame gyro yaw rate).
      const imuSample: ImuSample = { accelForward: 2.5, headingRate: 90 };
      sensors.popImuSample.mockReturnValue(imuSample);

      jest.advanceTimersByTime(1000);

      expect(ekf.predict).toHaveBeenCalledWith(1.0, 2.5, 90);
    });

    it('falls back to constant-velocity prediction when forward accel is unknown', () => {
      const imuSample: ImuSample = { accelForward: null, headingRate: -12 };
      sensors.popImuSample.mockReturnValue(imuSample);

      jest.advanceTimersByTime(1000);

      // null accelForward → 0 (GPS-only), heading rate still applied.
      expect(ekf.predict).toHaveBeenCalledWith(1.0, 0, -12);
    });

    it('gps callback routes to ekf.update', () => {
      const onGpsFix = sensors.start.mock.calls[0][0].onGpsFix;

      onGpsFix(37.7749, -122.4194);

      expect(ekf.update).toHaveBeenCalledWith(37.7749, -122.4194, undefined);
    });

    it('holds the published fix while the rider stands still (the avatar must not wander)', () => {
      (ekf as any).lat = 19.0;
      (ekf as any).lng = 72.0;
      (ekf as any).speed = 0;
      (ekf as any).heading = 90;
      (ekf as any).accuracyM = 8;
      (ekf as any).spoofFlag = false;
      (ekf as any).nisScore = 0;
      const onGpsFix = sensors.start.mock.calls[0][0].onGpsFix;
      onGpsFix(19.0, 72.0, { accuracyM: 8, speedMps: 0.1, headingDeg: 90 });
      sensors.popImuSample.mockReturnValue({ accelForward: 0.4, headingRate: 7 });

      jest.advanceTimersByTime(1000);
      const first = publisher.publish.mock.calls[0][0] as any;

      // 4 m of GPS jitter and IMU noise while standing: the published fix must not move.
      (ekf as any).lat = 19.00004;
      (ekf as any).lng = 72.00004;
      jest.advanceTimersByTime(1000);
      const second = publisher.publish.mock.calls[1][0] as any;
      expect(second.lat).toBe(first.lat);
      expect(second.lng).toBe(first.lng);
      expect(second.speedMps).toBe(0);
      expect(ekf.speed).toBe(0); // zero-velocity update
      // C1: while the stationary hold is engaged there is NO prediction at all —
      // extrapolating with the pre-stop speed is what froze a 6 m overshoot in.
      expect(ekf.predict).not.toHaveBeenCalled();
    });

    it('follows the rider again as soon as they really move', () => {
      (ekf as any).lat = 19.0;
      (ekf as any).lng = 72.0;
      (ekf as any).speed = 0;
      (ekf as any).heading = 0;
      (ekf as any).accuracyM = 8;
      (ekf as any).spoofFlag = false;
      (ekf as any).nisScore = 0;
      const onGpsFix = sensors.start.mock.calls[0][0].onGpsFix;
      onGpsFix(19.0, 72.0, { accuracyM: 8, speedMps: 0, headingDeg: 0 });
      sensors.popImuSample.mockReturnValue(null);
      jest.advanceTimersByTime(1000);

      // Walking: 30 m north, the platform itself reports 1.4 m/s.
      (ekf as any).lat = 19.00027;
      (ekf as any).speed = 1.4;
      onGpsFix(19.00027, 72.0, { accuracyM: 8, speedMps: 1.4, headingDeg: 0 });
      jest.advanceTimersByTime(1000);
      const moved = publisher.publish.mock.calls[1][0] as any;

      expect(moved.lat).toBeCloseTo(19.00027, 6);
      expect(moved.speedMps).toBe(1.4);
    });

    it('continues ticking when publisher.publish does not throw (caught Firestore failures)', () => {
      sensors.popImuSample.mockReturnValue(null);
      // Simulate publisher succeeding (or having internally caught an error)
      publisher.publish.mockImplementation(() => {});

      jest.advanceTimersByTime(1000);
      expect(publisher.publish).toHaveBeenCalledTimes(1);

      jest.advanceTimersByTime(1000);
      expect(publisher.publish).toHaveBeenCalledTimes(2);

      jest.advanceTimersByTime(1000);
      expect(publisher.publish).toHaveBeenCalledTimes(3);
    });

    it('cleans up on stop', async () => {
      await service.stop();

      expect(sensors.stop).toHaveBeenCalled();

      // Timer should be cleared, advancing time shouldn't call predict again
      ekf.predict.mockClear();
      jest.advanceTimersByTime(1000);
      expect(ekf.predict).not.toHaveBeenCalled();
    });
  });

  describe('Anti-spoof metadata comes from the EKF (never placeholders)', () => {
    beforeEach(async () => {
      (requestLocationPermission as jest.Mock).mockResolvedValue(true);
      await service.start();
      const onGpsFix = sensors.start.mock.calls[0][0].onGpsFix;
      onGpsFix(37.7749, -122.4194);
    });

    it('publishes the EKF spoof flag and NIS score on the default (fused) path', () => {
      (ekf as any).spoofFlag = true;
      (ekf as any).nisScore = 42.5;
      (ekf as any).accuracyM = 7.25;
      (ekf as any).lat = 12.34;
      (ekf as any).lng = 56.78;
      (ekf as any).speed = 3.5;
      (ekf as any).heading = 180;

      sensors.popImuSample.mockReturnValue(null);
      jest.advanceTimersByTime(1000);

      expect(publisher.publish).toHaveBeenCalledWith(
        expect.objectContaining({
          lat: 12.34,
          lng: 56.78,
          speedMps: 3.5,
          headingDeg: 180,
          spoofFlag: true,
          nisScore: 42.5,
          accuracyM: 7.25,
        }),
      );
    });
  });

  describe('Fix consensus gate (on-device freeze: stale filter, spoof, bad fixes)', () => {
    beforeEach(async () => {
      (requestLocationPermission as jest.Mock).mockResolvedValue(true);
      await service.start();
    });

    it('re-acquires a filter that was restored stale instead of staying frozen', async () => {
      // The on-device failure: the EKF was restored from a save taken 300 m
      // back, so every real fix read as a spoof, the detector latched and the
      // filter never updated again — the rider's position, speed and ETA were
      // stuck for the whole ride.
      const restored = new TrackingService({
        ekf,
        sensors,
        publisher,
        hlc,
        tickMs: 1000,
        ekfInitialized: true, // the state came back from a save
      });
      (ekf as any).lat = 19.0;
      (ekf as any).lng = 72.0;
      (ekf as any).spoofFlag = true; // the filter is flagged and would refuse to update
      await restored.start();
      const calls = sensors.start.mock.calls;
      const onGpsFix = calls[calls.length - 1][0].onGpsFix;

      onGpsFix(19.0027, 72.0, { accuracyM: 8, speedMps: 8, headingDeg: 0 });

      // The filter must be re-seeded at the rider's real position...
      expect(ekf.reacquire).toHaveBeenCalledWith(19.0027, 72.0, 0, 8);
      // ...and must not be fed the stale-state innovation that used to trip the detector.
      expect(ekf.update).not.toHaveBeenCalled();

      await restored.stop();
    });

    it('rejects a lone outlier fix and flags it instead of moving the filter', () => {
      (ekf as any).lat = 19.0;
      (ekf as any).lng = 72.0;
      (ekf as any).spoofFlag = false;
      (ekf as any).accuracyM = 8;
      const onGpsFix = sensors.start.mock.calls[0][0].onGpsFix;

      onGpsFix(19.0, 72.0, { accuracyM: 8, speedMps: 8, headingDeg: 0 });
      onGpsFix(19.0001, 72.0, { accuracyM: 8, speedMps: 8, headingDeg: 0 });
      onGpsFix(19.0002, 72.0, { accuracyM: 8, speedMps: 8, headingDeg: 0 });
      onGpsFix(19.03, 72.0, { accuracyM: 5, speedMps: 8, headingDeg: 0 }); // spoof

      // The spoofed fix never reaches the filter.
      expect(ekf.update).not.toHaveBeenCalledWith(19.03, 72.0, expect.anything());
      expect(ekf.update).not.toHaveBeenCalledWith(19.03, 72.0);

      sensors.popImuSample.mockReturnValue(null);
      jest.advanceTimersByTime(1000);
      const published = publisher.publish.mock.calls[0][0] as any;
      expect(published.spoofFlag).toBe(true);
    });

    it('ignores a fix whose accuracy is hopeless', () => {
      const onGpsFix = sensors.start.mock.calls[0][0].onGpsFix;

      onGpsFix(19.0, 72.0, { accuracyM: 8000, speedMps: 0, headingDeg: 0 });

      expect(ekf.update).not.toHaveBeenCalled();
      expect(ekf.initialize).not.toHaveBeenCalled();
      jest.advanceTimersByTime(1000);
      expect(publisher.publish).not.toHaveBeenCalled();
    });

    it('feeds the filter the reported accuracy so the measurement noise is honest', () => {
      (ekf as any).lat = 19.0;
      (ekf as any).lng = 72.0;
      const onGpsFix = sensors.start.mock.calls[0][0].onGpsFix;

      onGpsFix(19.0, 72.0, { accuracyM: 8, speedMps: 8, headingDeg: 0 });
      onGpsFix(19.0001, 72.0, { accuracyM: 25, speedMps: 8, headingDeg: 0 });

      expect(ekf.update).toHaveBeenCalledWith(19.0001, 72.0, 25);
    });
  });

  describe('Raw GPS mode', () => {
    it('publishes the raw fix but still reports real EKF anti-spoof metadata', async () => {
      const rawService = new TrackingService({ ekf, sensors, publisher, hlc, tickMs: 1000, rawGps: true });
      (requestLocationPermission as jest.Mock).mockResolvedValue(true);
      await rawService.start();

      const onGpsFix = sensors.start.mock.calls[0][0].onGpsFix;
      // The EKF would report a different (filtered) position; raw mode must use
      // the hardware fix for the coordinate...
      (ekf as any).lat = 11.11;
      (ekf as any).lng = 22.22;
      // ...but the anti-spoof metadata must come from the EKF, not literals.
      (ekf as any).spoofFlag = true;
      (ekf as any).nisScore = 17.5;
      onGpsFix(19.2183, 72.9781, { accuracyM: 8, speedMps: 0, headingDeg: 90 });

      sensors.popImuSample.mockReturnValue({ accelForward: 5, headingRate: 30 });
      jest.advanceTimersByTime(1000);

      // No prediction in raw mode.
      expect(ekf.predict).not.toHaveBeenCalled();
      expect(publisher.publish).toHaveBeenCalledTimes(1);
      expect(publisher.publish).toHaveBeenCalledWith(
        expect.objectContaining({
          lat: 19.2183,
          lng: 72.9781,
          accuracyM: 8,
          spoofFlag: true,   // from the EKF, not hardcoded false
          nisScore: 17.5,    // from the EKF, not hardcoded 0
        }),
      );
      await rawService.stop();
    });
  });

  describe('Fusion degradation reporting', () => {
    beforeEach(async () => {
      (requestLocationPermission as jest.Mock).mockResolvedValue(true);
      await service.start();
      const onGpsFix = sensors.start.mock.calls[0][0].onGpsFix;
      onGpsFix(37.7749, -122.4194);
    });

    it('is not degraded while IMU samples arrive', () => {
      sensors.popImuSample.mockReturnValue({ accelForward: 1, headingRate: 2 });
      jest.advanceTimersByTime(1000);
      expect(service.imuDegraded).toBe(false);
    });

    it('reports degradation after sustained missing IMU without fabricating data', () => {
      sensors.popImuSample.mockReturnValue(null);
      for (let i = 0; i < 5; i++) {
        jest.advanceTimersByTime(1000);
      }
      expect(service.imuDegraded).toBe(true);
      // Missing IMU must not be turned into a zero-acceleration predict call.
      expect(ekf.predict).not.toHaveBeenCalled();
    });

    it('recovers to non-degraded when IMU samples resume', () => {
      sensors.popImuSample.mockReturnValue(null);
      for (let i = 0; i < 5; i++) jest.advanceTimersByTime(1000);
      expect(service.imuDegraded).toBe(true);

      sensors.popImuSample.mockReturnValue({ accelForward: 2, headingRate: 5 });
      jest.advanceTimersByTime(1000);
      expect(service.imuDegraded).toBe(false);
    });

    it('resets degradation state on stop', async () => {
      sensors.popImuSample.mockReturnValue(null);
      for (let i = 0; i < 5; i++) jest.advanceTimersByTime(1000);
      expect(service.imuDegraded).toBe(true);

      await service.stop();
      expect(service.imuDegraded).toBe(false);
    });
  });

  describe('EKF cold-start initialization', () => {
    it('initializes the EKF at the first fix and updates on subsequent fixes', async () => {
      const fresh = new TrackingService({ ekf, sensors, publisher, hlc, tickMs: 1000 });
      (requestLocationPermission as jest.Mock).mockResolvedValue(true);
      await fresh.start();

      const onGpsFix = sensors.start.mock.calls[0][0].onGpsFix;
      onGpsFix(19.1, 72.86, { headingDeg: 45 });

      // First fix positions the filter — it must NOT be treated as an update
      // from (0,0), which is what made the on-device filter diverge.
      expect(ekf.initialize).toHaveBeenCalledWith(19.1, 72.86, 45, undefined);
      expect(ekf.update).not.toHaveBeenCalled();

      onGpsFix(19.1001, 72.8601);
      expect(ekf.update).toHaveBeenCalledWith(19.1001, 72.8601, undefined);

      await fresh.stop();
    });

    it('treats the first fix as an update when the EKF was restored (ekfInitialized=true)', async () => {
      const restored = new TrackingService({ ekf, sensors, publisher, hlc, tickMs: 1000, ekfInitialized: true });
      (requestLocationPermission as jest.Mock).mockResolvedValue(true);
      await restored.start();

      const onGpsFix = sensors.start.mock.calls[0][0].onGpsFix;
      onGpsFix(19.1, 72.86);

      expect(ekf.initialize).not.toHaveBeenCalled();
      expect(ekf.update).toHaveBeenCalledWith(19.1, 72.86, undefined);

      await restored.stop();
    });
  });
});
