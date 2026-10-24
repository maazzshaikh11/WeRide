/**
 * Regression: the ride that produced no position, no speed and no ETA.
 *
 * On device the EKF was restored from a save taken 300 m back, every real fix
 * read as a spoof, the detector latched and the filter never updated again.
 * The published fix froze at the start of the ride with a 500 m accuracy and
 * speed 0, so the app had no usable own position at all (no marker, no speed,
 * no ETA, "location not available yet" for hazard reports) and the crew saw a
 * red avatar hundreds of metres away.
 *
 * These tests drive the real EKF through the real TrackingService.
 */
import { TrackingService } from '../src/trackingService';
import { Ekf } from '../src/ekf';
import { HLC } from '@hazard/hlc/hlc';

jest.mock('../src/permissions', () => ({
  requestLocationPermission: jest.fn().mockResolvedValue(true),
}));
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
jest.mock('react-native-geolocation-service', () => ({}), { virtual: true });
jest.mock('react-native-background-geolocation', () => ({}), { virtual: true });
jest.mock('react-native-sensors', () => ({}), { virtual: true });
jest.mock('socket.io-client', () => ({}), { virtual: true });
jest.mock('@react-native-firebase/firestore', () => ({}), { virtual: true });

const METERS_PER_DEG_LAT = 111320;

interface FakeSensors {
  start: jest.Mock;
  stop: jest.Mock;
  popImuSample: jest.Mock;
  onGpsFix: (lat: number, lng: number, meta?: unknown) => void;
}

function fakeSensors(): FakeSensors {
  const s: FakeSensors = {
    start: jest.fn(async (cb: { onGpsFix: (lat: number, lng: number, meta?: unknown) => void }) => {
      s.onGpsFix = cb.onGpsFix;
    }),
    stop: jest.fn().mockResolvedValue(undefined),
    popImuSample: jest.fn().mockReturnValue(null),
    onGpsFix: () => undefined,
  };
  return s;
}

function fakePublisher() {
  const published: Record<string, unknown>[] = [];
  return {
    published,
    publish: jest.fn((p: Record<string, unknown>) => {
      published.push(p);
    }),
  };
}

describe('A ride that starts from a stale filter', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('follows the rider instead of freezing at the start of the ride', async () => {
    // The filter as it was restored: parked where the ride started, hours old.
    const stale = new Ekf({ lat: 19.3445, lng: 72.9519, speed: 0, heading: 0 });
    stale.initialize(19.3445, 72.9519, 0);
    const sensors = fakeSensors();
    const publisher = fakePublisher();
    const service = new TrackingService({
      ekf: stale,
      sensors: sensors as never,
      publisher: publisher as never,
      hlc: HLC.fresh(),
      tickMs: 1000,
      ekfInitialized: true, // the state was restored from a save
    });

    await service.start();

    // The rider is 300 m further along the road and actually riding.
    const startLat = 19.3445;
    const rideLat = startLat + 300 / METERS_PER_DEG_LAT;
    for (let i = 0; i < 10; i++) {
      sensors.onGpsFix(rideLat, 72.9519, { accuracyM: 8, speedMps: 8, headingDeg: 0 });
    }
    jest.advanceTimersByTime(1000);

    const last = publisher.published[publisher.published.length - 1];
    const lat = last.lat as number;

    // The published position is the rider's real position, not the stale one.
    expect(Math.abs(lat - rideLat) * METERS_PER_DEG_LAT).toBeLessThan(30);
    // The rider is not flagged as a spoof.
    expect(last.spoofFlag).toBe(false);
    // The speed is the ridden speed, not 0.
    expect(last.speedMps as number).toBeGreaterThan(4);
    // The accuracy is a real one, not a blown-up covariance.
    expect(last.accuracyM as number).toBeLessThan(100);

    await service.stop();
  });

  it('still reports the ridden speed when the platform reports no speed', async () => {
    const ekf = new Ekf({ lat: 19.0, lng: 72.0 });
    ekf.initialize(19.0, 72.0, 0);
    const sensors = fakeSensors();
    const publisher = fakePublisher();
    const service = new TrackingService({
      ekf,
      sensors: sensors as never,
      publisher: publisher as never,
      hlc: HLC.fresh(),
      tickMs: 1000,
    });

    await service.start();

    // 8 m per second north, no speedMps from the platform (common on Android).
    for (let i = 0; i < 10; i++) {
      const lat = 19.0 + (i * 8) / METERS_PER_DEG_LAT;
      sensors.onGpsFix(lat, 72.0, { accuracyM: 8 });
      jest.advanceTimersByTime(1000);
    }

    const last = publisher.published[publisher.published.length - 1];
    expect(last.speedMps as number).toBeGreaterThan(4);

    await service.stop();
  });

  it('still rejects a spoofed position that disagrees with the track', async () => {
    const ekf = new Ekf({ lat: 19.0, lng: 72.0 });
    ekf.initialize(19.0, 72.0, 0);
    const sensors = fakeSensors();
    const publisher = fakePublisher();
    const service = new TrackingService({
      ekf,
      sensors: sensors as never,
      publisher: publisher as never,
      hlc: HLC.fresh(),
      tickMs: 1000,
    });

    await service.start();

    for (let i = 0; i < 5; i++) {
      sensors.onGpsFix(19.0 + (i * 10) / METERS_PER_DEG_LAT, 72.0, { accuracyM: 8, speedMps: 8, headingDeg: 0 });
    }
    // A spoofed fix 2 km away.
    sensors.onGpsFix(19.02, 72.0, { accuracyM: 5, speedMps: 8, headingDeg: 0 });
    jest.advanceTimersByTime(1000);

    const last = publisher.published[publisher.published.length - 1];
    // The rider's position did not move to the spoofed spot...
    expect(Math.abs((last.lat as number) - 19.0)).toBeLessThan(0.0005);
    // ...and the fix is flagged so the crew is warned.
    expect(last.spoofFlag).toBe(true);

    await service.stop();
  });
});
