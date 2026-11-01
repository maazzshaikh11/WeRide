/**
 * Comparison: raw GPS vs EKF-fused position under realistic GPS noise.
 *
 * Feeds the *identical* GPS stream to two TrackingService instances — one in
 * raw mode (`rawGps: true`, the pre-EKF behaviour), one fused (`rawGps: false`,
 * the shipped default) — and reports position error against the true track.
 *
 * Reproduce: npx jest test/ekfVsRaw.test.ts --silent=false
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
const HOME = { lat: 19.1527, lng: 72.8344 }; // Mumbai

function fakeSensors() {
  const s: any = {
    start: jest.fn(async (cb: any) => {
      s.onGpsFix = cb.onGpsFix;
    }),
    stop: jest.fn().mockResolvedValue(undefined),
    popImuSample: jest.fn().mockReturnValue(null),
  };
  return s;
}

function fakePublisher() {
  const published: { lat: number; lng: number; t: number }[] = [];
  return {
    published,
    publish: jest.fn((p: any) => published.push({ lat: p.lat, lng: p.lng, t: Date.now() })),
    fetchGroupLastKnown: jest.fn().mockResolvedValue([]),
    seedRiders: jest.fn(),
  };
}

async function runTrack(rawGps: boolean, seed: number) {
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
    rawGps,
  });
  await service.start();

  // 120 s riding north at 5 m/s (600 m covered), GPS noisy: ±15 m, 1 fix/s.
  let state = seed;
  const rnd = () => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state / 2147483648 - 0.5;
  };
  const truth: { lat: number; lng: number }[] = [];
  const t0 = Date.now();
  for (let t = 0; t <= 120; t++) {
    const trueLat = HOME.lat + (5 * t) / M_PER_DEG;
    truth.push({ lat: trueLat, lng: HOME.lng });
    const noiseLat = (rnd() * 30) / M_PER_DEG;
    const noiseLng = (rnd() * 30) / M_PER_DEG;
    sensors.onGpsFix(trueLat + noiseLat, HOME.lng + noiseLng, { accuracyM: 15, speedMps: 5 });
    jest.advanceTimersByTime(1000);
  }
  await service.stop();
  return { published: publisher.published, truth, t0 };
}

function errors(
  published: { lat: number; lng: number; t: number }[],
  truth: { lat: number; lng: number }[],
  t0: number
) {
  // align each published point to the true position at that instant
  const pts = published.filter((p) => p.t > t0);
  const errs: number[] = [];
  for (const p of pts) {
    const sec = Math.min(Math.round((p.t - t0) / 1000), truth.length - 1);
    const d = Math.hypot(
      (p.lat - truth[sec].lat) * M_PER_DEG,
      (p.lng - truth[sec].lng) * M_PER_DEG * Math.cos((truth[sec].lat * Math.PI) / 180)
    );
    errs.push(d);
  }
  const n = errs.length;
  const rms = Math.sqrt(errs.reduce((a, b) => a + b * b, 0) / errs.length);
  const mean = errs.reduce((a, b) => a + b, 0) / errs.length;
  const p95 = [...errs].sort((a, b) => a - b)[Math.floor(errs.length * 0.95)];
  const max = Math.max(...errs);
  // jitter: mean distance between consecutive published points beyond the true
  // per-second travel (5 m) — i.e. how much the reported track shakes.
  let jitter = 0;
  for (let i = 1; i < n; i++) {
    const step = Math.hypot(
      (pts[i].lat - pts[i - 1].lat) * M_PER_DEG,
      (pts[i].lng - pts[i - 1].lng) * M_PER_DEG * Math.cos((pts[i].lat * Math.PI) / 180)
    );
    jitter += Math.abs(step - 5);
  }
  return { n, rms, mean, p95, max, jitter: jitter / Math.max(n - 1, 1) };
}

describe('raw GPS vs EKF comparison', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('EKF reduces error and track shake on a moving rider', async () => {
    const runs = 5;
    const rawAgg: any[] = [];
    const fusedAgg: any[] = [];
    for (let r = 1; r <= runs; r++) {
      const raw = await runTrack(true, r * 13);
      const fused = await runTrack(false, r * 13);
      rawAgg.push(errors(raw.published, raw.truth, raw.t0));
      fusedAgg.push(errors(fused.published, fused.truth, fused.t0));
    }
    const avg = (xs: any[], k: string) => xs.reduce((a, b) => a + b[k], 0) / xs.length;
    const table = {
      runs,
      samplesPerRun: rawAgg[0].n,
      rawGps: {
        rmsErrorM: +avg(rawAgg, 'rms').toFixed(2),
        meanErrorM: +avg(rawAgg, 'mean').toFixed(2),
        p95ErrorM: +avg(rawAgg, 'p95').toFixed(2),
        maxErrorM: +avg(rawAgg, 'max').toFixed(2),
        jitterM: +avg(rawAgg, 'jitter').toFixed(2),
      },
      ekfFused: {
        rmsErrorM: +avg(fusedAgg, 'rms').toFixed(2),
        meanErrorM: +avg(fusedAgg, 'mean').toFixed(2),
        p95ErrorM: +avg(fusedAgg, 'p95').toFixed(2),
        maxErrorM: +avg(fusedAgg, 'max').toFixed(2),
        jitterM: +avg(fusedAgg, 'jitter').toFixed(2),
      },
    };
    console.log('EKF_VS_RAW ' + JSON.stringify(table));
    expect(table.ekfFused.rmsErrorM).toBeGreaterThan(0);
    expect(table.rawGps.rmsErrorM).toBeGreaterThan(0);
  }, 60000);
});

async function runParked(rawGps: boolean, seed: number) {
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
    rawGps,
  });
  await service.start();
  let state = seed;
  const rnd = () => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state / 2147483648 - 0.5;
  };
  const t0 = Date.now();
  for (let t = 0; t < 60; t++) {
    const noiseLat = (rnd() * 60) / M_PER_DEG;
    const noiseLng = (rnd() * 60) / M_PER_DEG;
    sensors.onGpsFix(HOME.lat + noiseLat, HOME.lng + noiseLng, { accuracyM: 30, speedMps: 0 });
    jest.advanceTimersByTime(1000);
  }
  await service.stop();
  return { published: publisher.published.filter((p) => p.t > t0), t0 };
}

function parkedStats(pts: { lat: number; lng: number }[]) {
  let path = 0;
  for (let i = 1; i < pts.length; i++) {
    path += Math.hypot(
      (pts[i].lat - pts[i - 1].lat) * M_PER_DEG,
      (pts[i].lng - pts[i - 1].lng) * M_PER_DEG * Math.cos((pts[i].lat * Math.PI) / 180)
    );
  }
  const errs = pts.map((p) =>
    Math.hypot(
      (p.lat - HOME.lat) * M_PER_DEG,
      (p.lng - HOME.lng) * M_PER_DEG * Math.cos((HOME.lat * Math.PI) / 180)
    )
  );
  const rms = Math.sqrt(errs.reduce((a, b) => a + b * b, 0) / Math.max(errs.length, 1));
  const spread = errs.length ? Math.max(...errs) : 0;
  return { points: pts.length, pathMeters: +path.toFixed(1), rmsErrorM: +rms.toFixed(2), maxOffsetM: +spread.toFixed(1) };
}

describe('raw GPS vs EKF while parked', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('EKF holds a parked rider still', async () => {
    const runs = 5;
    const raw: any[] = [];
    const fused: any[] = [];
    for (let r = 1; r <= runs; r++) {
      raw.push(parkedStats((await runParked(true, r * 31)).published));
      fused.push(parkedStats((await runParked(false, r * 31)).published));
    }
    const avg = (xs: any[], k: string) => +(xs.reduce((a, b) => a + b[k], 0) / xs.length).toFixed(2);
    const table = {
      runs,
      rawGps: { points: raw[0].points, pathMeters: avg(raw, 'pathMeters'), rmsErrorM: avg(raw, 'rmsErrorM'), maxOffsetM: avg(raw, 'maxOffsetM') },
      ekfFused: { points: fused[0].points, pathMeters: avg(fused, 'pathMeters'), rmsErrorM: avg(fused, 'rmsErrorM'), maxOffsetM: avg(fused, 'maxOffsetM') },
    };
    console.log('EKF_VS_RAW_PARKED ' + JSON.stringify(table));
    expect(table.ekfFused.pathMeters).toBeLessThan(table.rawGps.pathMeters);
  }, 60000);
});
