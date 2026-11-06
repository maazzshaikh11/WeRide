/**
 * STEP 0: simulator fidelity.
 *
 * Runs scenarios through the REAL TrackingService (consensus gate, EKF update,
 * stationary hold, publish) and compares the camera metrics with the M0 modelled
 * pipeline. The camera writer is the same legacy one in both runs, so the only
 * difference is the position source.
 */
// modules/tracking has its own node_modules; these two native modules are not
// resolvable from the app root, so they are virtual-mocked for the harness.
jest.mock('react-native-geolocation-service', () => ({
  requestAuthorization: jest.fn(async () => 'granted'),
  watchPosition: jest.fn(),
  clearWatch: jest.fn(),
}), { virtual: true });
jest.mock('react-native-sensors', () => ({
  accelerometer: { subscribe: jest.fn() },
  gyroscope: { subscribe: jest.fn() },
  setUpdateIntervalForType: jest.fn(),
}), { virtual: true });

import { gauss, meters, rng, Scenario } from '../src/screens/map/sim/harness';
import { followDecision, freshFollow } from '../src/screens/map/sim/legacyFollow';
import { formatTable, metricsFrom, runScenario, Write } from '../src/screens/map/sim/run';
import { createRealPipeline } from '../src/screens/map/sim/realPipeline';
import { SINGLE } from '../src/screens/map/sim/scenarios';

const M_LAT = 1 / 111_320;

/** The same scenario, but the recorded position comes from the real tracker. */
async function runReal(sc: Scenario, imu: boolean): Promise<{ metrics: ReturnType<typeof metricsFrom>; published: number; rejectedNoMove: number }> {
  const pipeline = await createRealPipeline({ imu });
  let prev = { lat: NaN, lng: NaN };
  let rejectedNoMove = 0;
  const rand = rng(sc.seed);
  let state = freshFollow();
  const writes: Write[] = [];
  const period = Math.max(1, Math.round(1000 / sc.hz));

  for (let t = 0; t <= sc.durationMs; t += period) {
    const at = Math.max(0, Math.round(t + (sc.jitterMs ? (rand() - 0.5) * 2 * sc.jitterMs : 0)));
    if (sc.dropouts?.some(([a, b]) => at >= a && at < b)) {
      // No fix: the service keeps ticking on its own timer below.
      jest.advanceTimersByTime(period);
      continue;
    }
    if (sc.loss && rand() < sc.loss) {
      jest.advanceTimersByTime(period);
      continue;
    }

    const truth = sc.motion(at);
    const sigma = sc.noiseM ?? 0;
    const lat = truth.lat + (sigma ? (gauss(rand) * sigma) / 111_320 : 0);
    const lng = truth.lng + (sigma ? (gauss(rand) * sigma) / (111_320 * Math.cos((truth.lat * Math.PI) / 180)) : 0);
    const jumped = sc.jumpAt && Math.abs(at - sc.jumpAt.tMs) < period / 2;
    pipeline.pushFix(jumped ? lat + sc.jumpAt!.offsetM * M_LAT : lat, lng, {
      accuracyM: 5,
      speedMps: truth.speed,
      headingDeg: truth.heading,
    });
    if (imu) pipeline.pushImu(0, 0);
    jest.advanceTimersByTime(period);

    const pub = pipeline.published().at(-1);
    if (!pub) continue;
    if (Number.isFinite(prev.lat) && meters(prev, { lat: pub.lat, lng: pub.lng }) < 0.05) rejectedNoMove += 1;
    prev = { lat: pub.lat, lng: pub.lng };
    const d = followDecision(
      state,
      { t: at, lat: pub.lat, lng: pub.lng, speed: truth.speed, heading: pub.headingDeg },
      Date.now(),
    );
    state = d.state;
    if (d.write) {
      writes.push({ t: Date.now(), centre: { lat: pub.lat, lng: pub.lng }, heading: truth.heading, durationMs: d.write.durationMs, trigger: d.write.trigger, speed: truth.speed });
    }
  }

  await pipeline.stop();
  return { metrics: metricsFrom(sc, writes), published: pipeline.published().length, rejectedNoMove };
}

const NAMES = ['S1', 'S3', 'S5', 'S7', 'S8'];

describe('STEP 0 — real EKF + real stationary hold', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('produces camera metrics from the real tracker and compares with M0', async () => {
    const modelled: ReturnType<typeof metricsFrom>[] = [];
    const real: ReturnType<typeof metricsFrom>[] = [];
    for (const name of NAMES) {
      const sc = SINGLE.find((s) => s.name.startsWith(name))!;
      modelled.push(runScenario(sc));
      // eslint-disable-next-line no-await-in-loop -- deterministic, sequential by design
      const r = await runReal(sc, true);
      expect(r.published).toBeGreaterThan(0);
      real.push(r.metrics);
    }
    // eslint-disable-next-line no-console -- the two baselines are the artifact
    console.log('\nM0 modelled pipeline\n' + formatTable(modelled) + '\n\nSTEP 0 real EKF + hold\n' + formatTable(real));

    // G1 must hold for the real pipeline too.
    for (const m of real) expect(m.overlaps).toBe(0);
    // S4 is not in this list; S3 contains the stop, and the hold must keep it stable.
    const s3 = real.find((m) => m.name.startsWith('S3'))!;
    expect(s3.writes).toBeGreaterThan(0);
  });
});
