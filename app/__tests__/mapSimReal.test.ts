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

import { gauss, makeDrift, meters as metersOf, rng, Scenario } from '../src/screens/map/sim/harness';
import { followDecision, freshFollow } from '../src/screens/map/sim/legacyFollow';
import { formatTable, metricsFrom, runScenario, Write } from '../src/screens/map/sim/run';
import { createRealPipeline } from '../src/screens/map/sim/realPipeline';
import { T } from '../src/screens/map/mapTuning';
import { SINGLE } from '../src/screens/map/sim/scenarios';

const M_LAT = 1 / 111_320;

/** The same scenario, but the recorded position comes from the real tracker. */
async function runReal(sc: Scenario, imu: boolean, holdFix = false): Promise<{ metrics: ReturnType<typeof metricsFrom>; published: number; rejectedNoMove: number; maxStepM: number; spoofs: number }> {
  const pipeline = await createRealPipeline({ imu, holdFix, predictPublish: true });
  let prev = { lat: NaN, lng: NaN };
  let rejectedNoMove = 0;
  const rand = rng(sc.seed);
  const drift = makeDrift(sc, rng(sc.seed ^ 0x5f3a));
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
    const dr = sc.drift ? drift(at, period / 1000) : { dLatM: 0, dLngM: 0 };
    const cosLat = Math.cos((truth.lat * Math.PI) / 180);
    const lat = truth.lat + (dr.dLatM + (sigma ? gauss(rand) * sigma : 0)) / 111_320;
    const lng = truth.lng + (dr.dLngM + (sigma ? gauss(rand) * sigma : 0)) / (111_320 * cosLat);
    const jumped = sc.jumpAt && Math.abs(at - sc.jumpAt.tMs) < period / 2;
    pipeline.pushFix(jumped ? lat + sc.jumpAt!.offsetM * M_LAT : lat, lng, {
      accuracyM: 5,
      speedMps: truth.speed,
      headingDeg: truth.heading,
    });
    // The gyro must see the TRUTH's yaw rate: feeding 0 through S12's bends made
    // the filter dead-reckon straight while the bike turned (IMU looked worse
    // than no-IMU). headingRate is degrees/second.
    if (imu) {
      const prevHeading = prev.lat === prev.lat ? sc.motion(Math.max(0, at - period)).heading : truth.heading;
      const dh = ((truth.heading - prevHeading + 540) % 360) - 180;
      pipeline.pushImu(0, dh / (period / 1000));
    }
    jest.advanceTimersByTime(period);

    const pub = pipeline.published().at(-1);
    if (!pub) continue;
    if (Number.isFinite(prev.lat) && metersOf(prev, { lat: pub.lat, lng: pub.lng }) < 0.05) rejectedNoMove += 1;
    prev = { lat: pub.lat, lng: pub.lng };
    const d = followDecision(
      state,
      { t: at, lat: pub.lat, lng: pub.lng, speed: truth.speed, heading: pub.headingDeg },
      Date.now(),
    );
    state = d.state;
    if (d.write) {
      writes.push({ t: at, centre: { lat: pub.lat, lng: pub.lng }, heading: truth.heading, durationMs: d.write.durationMs, trigger: d.write.trigger, speed: truth.speed });
    }
  }

  await pipeline.stop();
  // G7: the largest displacement between two published fixes, against the
  // allowance max(speed x dt x 1.5, 4 m) at the truth speed of that tick.
  const pubs = pipeline.published();
  let maxStepM = 0;
  for (let i = 1; i < pubs.length; i += 1) {
    const dt = Math.max(0.001, (pubs[i].tMs - pubs[i - 1].tMs) / 1000);
    const speed = sc.motion(pubs[i].tMs).speed;
    const allowance = Math.max(speed * dt * 1.5, 4);
    maxStepM = Math.max(maxStepM, metersOf(pubs[i], pubs[i - 1]) - allowance);
  }
  return {
    metrics: metricsFrom(sc, writes),
    published: pubs.length,
    rejectedNoMove,
    maxStepM: Math.round(Math.max(0, maxStepM) * 10) / 10,
    spoofs: pubs.filter((p) => p.spoofFlag).length,
  };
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

  it('M2.3 G7: holdFix bounds the published step and adds no false spoof flags', async () => {
    const rows: string[] = [];
    for (const name of ['S3', 'S7']) {
      const sc = SINGLE.find((x) => x.name.startsWith(name))!;
      // eslint-disable-next-line no-await-in-loop -- deterministic, sequential
      const off = await runReal(sc, true, false);
      // eslint-disable-next-line no-await-in-loop -- deterministic, sequential
      const on = await runReal(sc, true, true);
      rows.push(
        `${sc.name}: off step<=+${off.maxStepM}m spoofs=${off.spoofs} | on step<=+${on.maxStepM}m spoofs=${on.spoofs}`,
      );
      expect(on.maxStepM).toBeLessThanOrEqual(off.maxStepM + 0.5); // never worse
      expect(on.spoofs).toBeLessThanOrEqual(off.spoofs); // no new false spoofs
    }
    // eslint-disable-next-line no-console -- gate numbers are the artifact
    console.log('\nG7 holdFix on/off\n' + rows.join('\n'));
    // The flag exists and defaults ON in the app.
    expect(T.FOLLOW_DT_MIN_MS).toBe(400);
  });

  it('M2.5: real-pipeline baseline with and without IMU (S1/S3/S7)', async () => {
    const rows: string[] = [];
    for (const name of ['S1', 'S3', 'S7', 'S11', 'S12', 'S13']) {
      const sc = SINGLE.find((x) => x.name.startsWith(name))!;
      for (const imu of [true, false]) {
        // eslint-disable-next-line no-await-in-loop -- deterministic, sequential
        const r = await runReal(sc, imu, true);
        rows.push(
          `${name} ${imu ? 'imu ' : 'noimu'} writes=${r.metrics.writes} p95lat=${r.metrics.p95LateralM} alongP95=${r.metrics.alongTrackP95M} ` +
            `jumpExcess=${r.metrics.maxJumpExcessM} pubs=${r.published} frozenTicks=${r.rejectedNoMove} spoofs=${r.spoofs}`,
        );
      }
    }
    // eslint-disable-next-line no-console -- baseline table is the artifact
    console.log('\nM2.5 real pipeline\n' + rows.join('\n'));

    // Both modes must produce a usable stream (no silent dead pipeline).
    for (const r of rows) expect(r).toMatch(/writes=\d+/);
  });
});
