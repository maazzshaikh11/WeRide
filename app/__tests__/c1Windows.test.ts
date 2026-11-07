/**
 * C1 redefinition (item 2): predictPublish ON vs OFF, per tick, in three windows.
 *
 *  - warm-up: the first 5 s
 *  - cruise : speed steady within 1 m/s for the previous 3 s
 *  - stop   : from the first deceleration to 3 s after standstill
 *
 * Gate: ON p95 <= OFF p95 + 0.5 m in EVERY window, and cruise p95 <= v*0.3 s + 1 m,
 * for S1/S3/S13 in both IMU modes. Stricter than the old cruise-only p95 because
 * it now also holds the windows that used to hide failures.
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

import { gauss, projectAlongM, rng, Scenario } from '../src/screens/map/sim/harness';
import { createRealPipeline } from '../src/screens/map/sim/realPipeline';
import { SINGLE } from '../src/screens/map/sim/scenarios';

const p95 = (v: number[]) => {
  if (!v.length) return 0;
  const s = [...v].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(s.length * 0.95))];
};

async function run(sc: Scenario, imu: boolean, predictPublish: boolean) {
  const pipe = await createRealPipeline({ imu, holdFix: true, predictPublish });
  const rand = rng(sc.seed);
  let prevSpeed = 0;
  const rows: Array<{ t: number; err: number; v: number }> = [];
  for (let t = 0; t <= sc.durationMs; t += 1000) {
    const truth = sc.motion(t);
    const cosLat = Math.cos((truth.lat * Math.PI) / 180);
    pipe.pushFix(
      truth.lat + (gauss(rand) * (sc.noiseM ?? 0)) / 111_320,
      truth.lng + (gauss(rand) * (sc.noiseM ?? 0)) / (111_320 * cosLat),
      { accuracyM: 5, speedMps: truth.speed, headingDeg: truth.heading },
    );
    if (imu) pipe.pushImu(truth.speed - prevSpeed, 0);
    prevSpeed = truth.speed;
    jest.advanceTimersByTime(1000);
    const p = pipe.published().at(-1)!;
    const err = Math.abs((projectAlongM(sc.route!, p) ?? 0) - (projectAlongM(sc.route!, sc.motion(t + 1000)) ?? 0));
    rows.push({ t: t + 1000, err, v: sc.motion(t + 1000).speed });
  }
  await pipe.stop();
  return rows;
}

/** Window membership from the truth speed alone (same for ON and OFF). */
function windows(sc: Scenario, rows: Array<{ t: number; v: number }>) {
  const warm: number[] = [];
  const cruise: number[] = [];
  const stop: number[] = [];
  let decelStart = -1;
  let stand = -1;
  for (let i = 0; i < rows.length; i += 1) {
    const r = rows[i];
    if (r.t <= 5000) warm.push(i);
    // Steady for 3 s: the last three samples within 1 m/s.
    if (i >= 3) {
      const vs = [rows[i - 2].v, rows[i - 1].v, r.v];
      if (Math.max(...vs) - Math.min(...vs) <= 1 && r.v > 3) cruise.push(i);
    }
    if (decelStart < 0 && i > 0 && r.v < rows[i - 1].v - 0.1) decelStart = i;
    if (stand < 0 && r.v === 0 && decelStart >= 0) stand = i;
    if (decelStart >= 0 && (stand < 0 || r.t <= rows[stand].t + 3000)) stop.push(i);
  }
  return { warm, cruise, stop };
}

const mean = (v: number[]) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0);

describe('C1 windows: predictPublish ON vs OFF', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('ON is never worse than OFF + 0.5 m, and cruise stays inside the speed-relative bound', async () => {
    const rowsOut: string[] = [];
    const failures: string[] = [];
    for (const name of ['S1', 'S3', 'S13']) {
      const sc = SINGLE.find((x) => x.name.startsWith(name))!;
      for (const imu of [true, false]) {
        // eslint-disable-next-line no-await-in-loop -- deterministic
        const off = await run(sc, imu, false);
        // eslint-disable-next-line no-await-in-loop -- deterministic
        const on = await run(sc, imu, true);
        const w = windows(sc, off);
        for (const key of ['warm', 'cruise', 'stop'] as const) {
          const idx = w[key];
          if (!idx.length) continue;
          const pOff = p95(idx.map((i) => off[i].err));
          const pOn = p95(idx.map((i) => on[i].err));
          const tag = `${name} ${imu ? 'imu' : 'noimu'} ${key}`;
          rowsOut.push(`${tag} off=${pOff.toFixed(1)} on=${pOn.toFixed(1)} n=${idx.length}`);
          if (pOn > pOff + 0.5) failures.push(`${tag}: ON ${pOn.toFixed(1)} > OFF ${pOff.toFixed(1)} + 0.5`);
          if (key === 'cruise') {
            const limit = mean(idx.map((i) => off[i].v)) * 0.3 + 1;
            if (pOn > limit) failures.push(`${tag}: p95 ${pOn.toFixed(1)} > limit ${limit.toFixed(1)}`);
          }
        }
      }
    }
    // eslint-disable-next-line no-console -- the table is the artifact
    console.log('\nC1 windows\n' + rowsOut.join('\n'));
    expect(failures).toEqual([]);
  });
});
