/**
 * Regression: a parked bike must not float.
 *
 * Real evidence (ride logs, Oct 31): standing still for 9 h recorded a 467 m
 * "path" with 106 m jumps between logged points, and another parked ride
 * recorded 6.34 km while netting 1.1 m. The 12 m publish hold alone let the
 * EKF keep creeping with GPS noise and re-anchor on every release.
 *
 * These tests drive the real EKF through the real TrackingService: while
 * standing still the published position must stay put (a zero-velocity update
 * feeds no position), and a real move must release the hold and follow.
 */
import { TrackingService } from '../src/trackingService';
import { Ekf } from '../src/ekf';
import { HLC } from '@hazard/hlc/hlc';

jest.mock('../src/permissions', () => ({
  requestLocationPermission: jest.fn().mockResolvedValue(true),
}));
jest.mock('../src/ekfStore', () => ({ persistEkf: jest.fn(), loadEkfState: jest.fn() }));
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

const M_PER_DEG = 111320;
const HOME = { lat: 19.1527, lng: 72.8344 };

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
  const published: { lat: number; lng: number; speedMps: number; accuracyM: number; headingDeg: number }[] = [];
  return {
    published,
    publish: jest.fn((p: { lat: number; lng: number; speedMps: number; accuracyM: number; headingDeg: number }) => {
      published.push({ lat: p.lat, lng: p.lng, speedMps: p.speedMps, accuracyM: p.accuracyM, headingDeg: p.headingDeg });
    }),
    fetchGroupLastKnown: jest.fn().mockResolvedValue([]),
    seedRiders: jest.fn(),
  };
}

const metersBetween = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) =>
  Math.hypot((a.lat - b.lat) * M_PER_DEG, (a.lng - b.lng) * M_PER_DEG * Math.cos(a.lat * Math.PI / 180));

describe('stationary hold (ZUPT)', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('a parked bike with ±30 m GPS noise does not wander', async () => {
    const ekf = new Ekf({ ...HOME, speed: 0, heading: 0 });
    ekf.initialize(HOME.lat, HOME.lng, 0);
    const sensors = fakeSensors();
    const publisher = fakePublisher();
    const service = new TrackingService({
      ekf,
      sensors: sensors as never,
      publisher: publisher as never,
      hlc: HLC.fresh(),
      tickMs: 100,
      ekfInitialized: true,
    });
    await service.start();

    // 60 s parked, fixes jittering up to ±30 m with poor (indoor) accuracy.
    let seed = 7;
    const rnd = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648 - 0.5;
    };
    for (let i = 0; i < 60; i++) {
      const dLat = (rnd() * 60) / M_PER_DEG;
      const dLng = (rnd() * 60) / M_PER_DEG;
      // every fix is 100ms apart, but the "same second" checks use Date.now which
      // fake timers advance only on advanceTimersByTime; keep 1 fix/second of noise
      sensors.onGpsFix(HOME.lat + dLat, HOME.lng + dLng, { accuracyM: 30, speedMps: 0 });
      jest.advanceTimersByTime(1000);
    }

    const pts = publisher.published.slice(1); // skip the seed fix
    expect(pts.length).toBeGreaterThan(30);
    // The first seconds settle (the filter learns it is parked); after that the
    // published point must be FROZEN, not drifting with the noise.
    const settled = pts.slice(10);
    const anchor = settled[0];
    const maxSpread = Math.max(...settled.map((p) => metersBetween(anchor, p)));
    expect(maxSpread).toBeLessThan(5);
    // And the speed stays 0 rather than creeping.
    expect(Math.max(...pts.map((p) => p.speedMps))).toBeLessThan(0.2);

    await service.stop();
  });

  it('a real move releases the hold and follows the rider', async () => {
    const ekf = new Ekf({ ...HOME, speed: 0, heading: 0 });
    ekf.initialize(HOME.lat, HOME.lng, 0);
    const sensors = fakeSensors();
    const publisher = fakePublisher();
    const service = new TrackingService({
      ekf,
      sensors: sensors as never,
      publisher: publisher as never,
      hlc: HLC.fresh(),
      tickMs: 100,
      ekfInitialized: true,
    });
    await service.start();

    // parked
    for (let i = 0; i < 10; i++) {
      sensors.onGpsFix(HOME.lat, HOME.lng, { accuracyM: 8, speedMps: 0 });
      jest.advanceTimersByTime(1000);
    }
    // now ride 120 m north at 8 m/s
    const rideLat = HOME.lat + 120 / M_PER_DEG;
    for (let i = 0; i < 6; i++) {
      sensors.onGpsFix(rideLat, HOME.lng, { accuracyM: 8, speedMps: 8, headingDeg: 0 });
      jest.advanceTimersByTime(1000);
    }

    const last = publisher.published[publisher.published.length - 1];
    expect(Math.abs(last.lat - rideLat) * M_PER_DEG).toBeLessThan(30);
    expect(last.speedMps).toBeGreaterThan(4);
    await service.stop();
  });

  it('keeps the parked position through speed spikes and a persistent GPS jump', async () => {
    const ekf = new Ekf({ ...HOME, speed: 0, heading: 0 });
    const sensors = fakeSensors();
    const publisher = fakePublisher();
    const service = new TrackingService({ ekf, sensors: sensors as never, publisher: publisher as never,
      hlc: HLC.fresh(), tickMs: 1000, holdFix: true, predictPublish: true });
    await service.start();
    for (let i = 0; i < 10; i++) {
      sensors.onGpsFix(HOME.lat, HOME.lng, { accuracyM: 20, speedMps: 0 });
      jest.advanceTimersByTime(1000);
    }
    const anchor = publisher.published[publisher.published.length - 1];
    for (let i = 0; i < 120; i++) {
      // A network location jumps 300 m and remains there; occasional speed
      // spikes are isolated rather than sustained movement.
      sensors.onGpsFix(HOME.lat + 300 / M_PER_DEG, HOME.lng,
        { accuracyM: 20, speedMps: i % 7 === 0 ? 2.5 : 0.5 });
      jest.advanceTimersByTime(1000);
    }
    // Even a persistent bogus speed must not turn an unmoving GPS position
    // into travel after the accumulated speed estimate grows large.
    for (let i = 0; i < 180; i++) {
      sensors.onGpsFix(HOME.lat + 300 / M_PER_DEG, HOME.lng, { accuracyM: 20, speedMps: 2.5 });
      jest.advanceTimersByTime(1000);
    }
    expect(Math.max(...publisher.published.slice(10).map((p) => metersBetween(anchor, p)))).toBeLessThan(1);
    await service.stop();
  });

  it('keeps a stationary anchor when an apparently accurate GPS fix jumps', async () => {
    const sensors = fakeSensors();
    const publisher = fakePublisher();
    const service = new TrackingService({ ekf: new Ekf({ ...HOME }), sensors: sensors as never,
      publisher: publisher as never, hlc: HLC.fresh(), tickMs: 1000, holdFix: true });
    await service.start();
    for (let i = 0; i < 10; i++) {
      sensors.onGpsFix(HOME.lat, HOME.lng, { accuracyM: 7, speedMps: 0 });
      jest.advanceTimersByTime(1000);
    }
    const before = publisher.published[publisher.published.length - 1];
    for (let i = 0; i < 60; i++) {
      sensors.onGpsFix(HOME.lat + 25 / M_PER_DEG, HOME.lng, { accuracyM: 6, speedMps: 0 });
      jest.advanceTimersByTime(1000);
    }
    expect(metersBetween(before, publisher.published[publisher.published.length - 1])).toBeLessThan(1);
    await service.stop();
  });

  it('does not claim higher accuracy than the stationary phone reports', async () => {
    const sensors = fakeSensors();
    const publisher = fakePublisher();
    const service = new TrackingService({ ekf: new Ekf({ ...HOME }), sensors: sensors as never,
      publisher: publisher as never, hlc: HLC.fresh(), tickMs: 1000, holdFix: true });
    await service.start();
    for (let i = 0; i < 90; i++) {
      sensors.onGpsFix(HOME.lat, HOME.lng, { accuracyM: 30, speedMps: 0 });
      jest.advanceTimersByTime(1000);
    }
    expect(publisher.published[publisher.published.length - 1].accuracyM).toBeGreaterThanOrEqual(30);
    await service.stop();
  });

  it('holds the published heading while parked even if the filter heading drifts', async () => {
    const ekf = new Ekf({ ...HOME, heading: 20 });
    const sensors = fakeSensors();
    const publisher = fakePublisher();
    const service = new TrackingService({ ekf, sensors: sensors as never,
      publisher: publisher as never, hlc: HLC.fresh(), tickMs: 1000, holdFix: true });
    await service.start();
    sensors.onGpsFix(HOME.lat, HOME.lng, { accuracyM: 8, speedMps: 0, headingDeg: 20 });
    jest.advanceTimersByTime(2000);
    const heading = publisher.published[publisher.published.length - 1].headingDeg;
    ekf.heading = 150;
    jest.advanceTimersByTime(1000);
    expect(publisher.published[publisher.published.length - 1].headingDeg).toBe(heading);
    for (let i = 1; i <= 6; i++) {
      sensors.onGpsFix(HOME.lat + i * 10 / M_PER_DEG, HOME.lng,
        { accuracyM: 8, speedMps: 10, headingDeg: 0 });
      jest.advanceTimersByTime(1000);
    }
    expect(publisher.published[publisher.published.length - 1].headingDeg).not.toBe(heading);
    await service.stop();
  });

  it('releases after sustained movement without platform speed', async () => {
    const ekf = new Ekf({ ...HOME, speed: 0, heading: 0 });
    const sensors = fakeSensors();
    const publisher = fakePublisher();
    const service = new TrackingService({ ekf, sensors: sensors as never, publisher: publisher as never,
      hlc: HLC.fresh(), tickMs: 1000, holdFix: true });
    await service.start();
    for (let i = 0; i < 8; i++) {
      sensors.onGpsFix(HOME.lat, HOME.lng, { accuracyM: 8, speedMps: 0 });
      jest.advanceTimersByTime(1000);
    }
    for (let i = 1; i <= 20; i++) {
      sensors.onGpsFix(HOME.lat + i * 8 / M_PER_DEG, HOME.lng, { accuracyM: 8, headingDeg: 0 });
      jest.advanceTimersByTime(1000);
    }
    const last = publisher.published[publisher.published.length - 1];
    expect(metersBetween(HOME, last)).toBeGreaterThan(70);
    await service.stop();
  });
});
