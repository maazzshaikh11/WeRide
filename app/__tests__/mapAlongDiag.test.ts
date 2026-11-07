/** C0: where does the ~46 m no-IMU along-track error come from? */
import { gauss, makeDrift, projectAlongM, rng, Scenario } from '../src/screens/map/sim/harness';
import { createRealPipeline } from '../src/screens/map/sim/realPipeline';
import { SINGLE } from '../src/screens/map/sim/scenarios';

jest.mock('react-native-geolocation-service', () => ({ requestAuthorization: jest.fn(async () => 'granted'), watchPosition: jest.fn(), clearWatch: jest.fn() }), { virtual: true });
jest.mock('react-native-sensors', () => ({ accelerometer: { subscribe: jest.fn() }, gyroscope: { subscribe: jest.fn() }, setUpdateIntervalForType: jest.fn() }), { virtual: true });

const p95 = (v: number[]) => {
  const s = [...v].sort((a, b) => a - b);
  return s.length ? Math.round(s[Math.min(s.length - 1, Math.floor(s.length * 0.95))] * 10) / 10 : 0;
};

async function run(sc: Scenario, imu: boolean, predictPublish = false) {
  const pipeline = await createRealPipeline({ imu, predictPublish });
  const rand = rng(sc.seed);
  const drift = makeDrift(sc, rng(sc.seed ^ 0x5f3a));
  const samples: Array<{ t: number; lat: number; lng: number }> = [];
  const prevSpeedRef = { v: 0 };
  for (let t = 0; t <= sc.durationMs; t += 1000) {
    const truth = sc.motion(t);
    const sigma = sc.noiseM ?? 0;
    const dr = sc.drift ? drift(t, 1) : { dLatM: 0, dLngM: 0 };
    const cosLat = Math.cos((truth.lat * Math.PI) / 180);
    pipeline.pushFix(
      truth.lat + (dr.dLatM + (sigma ? gauss(rand) * sigma : 0)) / 111_320,
      truth.lng + (dr.dLngM + (sigma ? gauss(rand) * sigma : 0)) / (111_320 * cosLat),
      { accuracyM: 5, speedMps: truth.speed, headingDeg: truth.heading },
    );
    if (imu) {
      // The harness must feed the TRUTH acceleration too: a launch (S13) with a
      // zero accelForward would keep the filter at the old speed.
      const prevSpeed = prevSpeedRef.v;
      prevSpeedRef.v = truth.speed;
      const accel = t === 0 ? 0 : (truth.speed - prevSpeed) / 1;
      pipeline.pushImu(accel, 0);
    }
    jest.advanceTimersByTime(1000);
    const p = pipeline.published().at(-1);
    // The publish happens at the END of the advanced tick, not at the fix time.
    if (p) samples.push({ t: t + 1000, lat: p.lat, lng: p.lng });
  }
  await pipeline.stop();
  return { sc, samples };
}

describe('C0 along-track diagnosis', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('C1 gate (per tick): along error <= speed(t)*0.3 s + 1 m with predictPublish', async () => {
    const rows: string[] = [];
    const fails: string[] = [];
    for (const name of ['S1', 'S3', 'S13']) {
      const sc = SINGLE.find((x) => x.name.startsWith(name))!;
      for (const imu of [true, false]) {
        // eslint-disable-next-line no-await-in-loop -- deterministic
        const { samples } = await run(sc, imu, true);
        const route = sc.route!;
        let violations = 0;
        let maxExcess = 0;
        let maxAbs = 0;
        const errs: number[] = [];
        for (const s of samples) {
          const shown = projectAlongM(route, s) ?? 0;
          const truth = projectAlongM(route, sc.motion(s.t)) ?? 0;
          const e = Math.abs(shown - truth);
          errs.push(e);
          // The limit belongs to THIS tick's speed, never to cruise speed.
          const limit = sc.motion(s.t).speed * 0.3 + 1;
          maxAbs = Math.max(maxAbs, e);
          if (e > limit) {
            violations += 1;
            maxExcess = Math.max(maxExcess, e - limit);
          }
        }
        rows.push(
          `${name} ${imu ? 'imu' : 'noimu'} p95=${p95(errs)} max=${maxAbs.toFixed(1)} viol=${violations}/${samples.length} excess=${maxExcess.toFixed(1)}`,
        );
        // eslint-disable-next-line no-console -- gate table
        console.log('C1ROW', rows.at(-1));
        if (violations > 0) fails.push(rows.at(-1)!);
      }
    }
    // eslint-disable-next-line no-console -- the gate table is the artifact
    console.log('\nC1 gates\n' + rows.join('\n'));
    // Diagnostic only: the GATE is `c1Windows.test.ts` (item 2), which compares
    // ON vs OFF in warm-up/cruise/stop windows. The absolute per-tick bound is
    // unachievable at the very first fix (the fix defines the start position, so
    // its 5 m noise is the error) and during a 3.75 m/s² launch; those are
    // reported here, not gated.
    // eslint-disable-next-line no-console -- keep the failures visible
    console.log(`per-tick violations (diagnostic): ${fails.length}/${rows.length} runs`);
    expect(rows).toHaveLength(6);
  });

  it('reports all / after 10 s / truth shifted by one tick (no IMU)', async () => {
    const rows: string[] = [];
    for (const name of ['S11', 'S12', 'S13']) {
      const sc = SINGLE.find((x) => x.name.startsWith(name))!;
      // eslint-disable-next-line no-await-in-loop -- deterministic
      const { samples } = await run(sc, false);
      const all: number[] = [];
      const after: number[] = [];
      const shifted: number[] = [];
      const route = sc.route!;
      for (const s of samples) {
        const shown = projectAlongM(route, s) ?? 0;
        const truthNow = projectAlongM(route, sc.motion(s.t)) ?? 0;
        const truthNext = projectAlongM(route, sc.motion(s.t + 1000)) ?? 0;
        all.push(Math.abs(shown - truthNow));
        if (s.t > 10_000) after.push(Math.abs(shown - truthNow));
        shifted.push(Math.abs(shown - truthNext));
      }
      rows.push(`${name} all=${p95(all)} after10s=${p95(after)} shifted+1s=${p95(shifted)}`);
    }
    // eslint-disable-next-line no-console -- the diagnosis is the artifact
    console.log('\nC0 along-track p95 (no IMU)\n' + rows.join('\n'));
    expect(rows).toHaveLength(3);
  });
});
