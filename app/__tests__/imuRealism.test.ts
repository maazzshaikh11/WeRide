/**
 * D2 — S12 (25 m bends, 8 m/s) through the real pipeline with a REALISTIC gyro:
 * bias ±1.5 °/s, 0.5 °/s RMS noise, 2 % scale error, 20° tilted mount, both bias
 * signs, deterministic seeds. Gate: IMU lateral p95 ≤ no-IMU p95 + 1 m.
 */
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

import { gauss, offSegmentM, rng, Scenario } from '../src/screens/map/sim/harness';
import { sampleImu } from '../src/screens/map/sim/imuModel';
import { createRealPipeline } from '../src/screens/map/sim/realPipeline';
import { SINGLE } from '../src/screens/map/sim/scenarios';

const p95 = (v: number[]) => {
  const s = [...v].sort((a, b) => a - b);
  return s.length ? Math.round(s[Math.min(s.length - 1, Math.floor(s.length * 0.95))] * 100) / 100 : 0;
};

async function run(sc: Scenario, mode: 'imu+' | 'imu-' | 'noimu', seed: number, headingQ = 4) {
  const q = new Array(16).fill(0);
  q[0] = (0.1 / 111_320) ** 2;
  q[5] = q[0];
  q[10] = 0.01;
  q[15] = headingQ;
  const pipe = await createRealPipeline({ imu: mode !== 'noimu', holdFix: true, predictPublish: false, q });
  const rand = rng(seed);
  const cfg = { biasDps: mode === 'imu-' ? -1.5 : 1.5, noiseDps: 0.5, scaleErr: 0.02, tiltDeg: Number(process.env.TILT ?? 20) };
  const dtMs = 1000;
  for (let t = 0; t <= sc.durationMs; t += dtMs) {
    const truth = sc.motion(t);
    const next = sc.motion(Math.min(sc.durationMs, t + dtMs));
    const cosLat = Math.cos((truth.lat * Math.PI) / 180);
    pipe.pushFix(truth.lat + (gauss(rand) * (sc.noiseM ?? 0)) / 111_320, truth.lng + (gauss(rand) * (sc.noiseM ?? 0)) / (111_320 * cosLat), {
      accuracyM: 5,
      speedMps: truth.speed,
      headingDeg: truth.heading,
    });
    if (mode !== 'noimu') {
      let dHead = next.heading - truth.heading;
      if (dHead > 180) dHead -= 360;
      if (dHead < -180) dHead += 360;
      const imu = sampleImu({ accel: (next.speed - truth.speed) / (dtMs / 1000), yawRateDps: dHead / (dtMs / 1000) }, rand, cfg);
      pipe.pushImu(imu.accelForward, imu.headingRate);
    }
    jest.advanceTimersByTime(dtMs);
  }
  await pipe.stop();
  const pubs = pipe.published();
  const route = sc.route!;
  const lateral = pubs.map((p) => {
    let best = Infinity;
    for (let i = 1; i < route.length; i += 1) best = Math.min(best, offSegmentM(p, { lat: route[i - 1][0], lng: route[i - 1][1] }, { lat: route[i][0], lng: route[i][1] }));
    return best;
  });
  return { n: pubs.length, lateralP95: p95(lateral), lateralMax: Math.round(Math.max(...lateral) * 100) / 100 };
}

describe('D2 realistic IMU', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('explores heading Q against a 1.5 deg/s bias (D3 groundwork)', async () => {
    const sc = SINGLE.find((s) => s.name.startsWith('S12'))!;
    const rows: string[] = [];
    const s1 = SINGLE.find((s) => s.name.startsWith('S1'))!;
    for (const [scn, label] of [[sc, 'S12'], [s1, 'S1']] as const) {
      for (const qh of [1, 4]) {
        let acc = 0;
        for (const seed of [11, 22, 33]) {
          // eslint-disable-next-line no-await-in-loop -- deterministic
          const r = await run(scn, 'imu+', seed, qh);
          acc += r.lateralP95;
        }
        rows.push(`${label} imu+ Qh=${qh} mean lateral p95=${Math.round((acc / 3) * 100) / 100}`);
      }
    }
    // eslint-disable-next-line no-console -- exploratory sweep
    console.log('\nD2 heading-Q sweep\n' + rows.join('\n'));
    expect(rows.length).toBeGreaterThan(0);
  });

  it('S12 IMU lateral p95 stays within 1 m of no-IMU', async () => {
    const sc = SINGLE.find((s) => s.name.startsWith('S12'))!;
    const rows: string[] = [];
    const res: Record<string, { lateralP95: number }> = {};
    for (const mode of ['noimu', 'imu+', 'imu-'] as const) {
      let acc = 0;
      let worst = 0;
      for (const seed of [11, 22, 33]) {
        // eslint-disable-next-line no-await-in-loop -- deterministic, sequential
        const r = await run(sc, mode, seed);
        rows.push(`S12 ${mode} seed=${seed} lateral p95=${r.lateralP95} max=${r.lateralMax} (${r.n} fixes)`);
        acc += r.lateralP95;
        worst = Math.max(worst, r.lateralP95);
      }
      res[mode] = { lateralP95: Math.round((acc / 3) * 100) / 100 };
      rows.push(`S12 ${mode} mean p95=${res[mode].lateralP95}`);
    }
    // eslint-disable-next-line no-console -- the gate numbers are the artifact
    console.log('\nD2 realistic IMU\n' + rows.join('\n'));
    expect(res['imu+'].lateralP95).toBeLessThanOrEqual(res.noimu.lateralP95 + 1);
    expect(res['imu-'].lateralP95).toBeLessThanOrEqual(res.noimu.lateralP95 + 1);
  });
});
