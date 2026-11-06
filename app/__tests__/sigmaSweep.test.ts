/**
 * D3 — reproducible tuning sweep: acceleration sigma {1,2,3,4,6} m/s² ×
 * yaw-rate sigma {20,40,60,90} °/s over S1/S3/S7/S12, IMU first.
 *
 * Mapping into the filter (documented, units checked against the transition):
 *   speed' = speed + a·dt  →  Var(speed) grows by σ_a²·dt²  →  Q[10] = σ_a²·dt²
 *   heading' = heading + ω·dt →  Var(heading) grows by σ_ω²·dt² → Q[15] = σ_ω²·dt²
 * with dt = 1 s (the tick), so the values below are the squared sigmas.
 *
 * Selection: minimise cross-track p95 + along-track p95, subject to NIS trip
 * rate ≤ 2 % and no false spoof flags. Raw NIS trips, rejections and spoof
 * counts are reported separately.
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

import { Ekf } from '@tracking/ekf';
import { gauss, offSegmentM, projectAlongM, rng, Scenario } from '../src/screens/map/sim/harness';
import { sampleImu } from '../src/screens/map/sim/imuModel';
import { createRealPipeline } from '../src/screens/map/sim/realPipeline';
import { SINGLE } from '../src/screens/map/sim/scenarios';

const p95 = (v: number[]) => {
  const s = [...v].sort((a, b) => a - b);
  return s.length ? Math.min(200, s[Math.min(s.length - 1, Math.floor(s.length * 0.95))]) : 0;
};

const NIS_THRESHOLD = new Ekf({ lat: 0, lng: 0 }).nisThreshold;

async function run(sc: Scenario, seed: number, sigmaA: number, sigmaW: number) {
  const q = new Array(16).fill(0);
  q[0] = (0.1 / 111_320) ** 2;
  q[5] = q[0];
  q[10] = sigmaA * sigmaA;
  q[15] = sigmaW * sigmaW;
  const pipe = await createRealPipeline({ imu: true, holdFix: true, predictPublish: false, q });
  const rand = rng(seed);
  const cfg = { biasDps: 1.5, noiseDps: 0.5, scaleErr: 0.02, tiltDeg: 20 };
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
    let dHead = next.heading - truth.heading;
    if (dHead > 180) dHead -= 360;
    if (dHead < -180) dHead += 360;
    const imu = sampleImu({ accel: (next.speed - truth.speed) / (dtMs / 1000), yawRateDps: dHead / (dtMs / 1000) }, rand, cfg);
    pipe.pushImu(imu.accelForward, imu.headingRate);
    jest.advanceTimersByTime(dtMs);
  }
  await pipe.stop();
  const pubs = pipe.published();
  const route = sc.route!;
  const cross: number[] = [];
  const along: number[] = [];
  pubs.forEach((p, i) => {
    let best = Infinity;
    for (let j = 1; j < route.length; j += 1) {
      best = Math.min(best, offSegmentM(p, { lat: route[j - 1][0], lng: route[j - 1][1] }, { lat: route[j][0], lng: route[j][1] }));
    }
    cross.push(best);
    // Published fix i corresponds to the truth sample at i x 1 s.
    along.push(Math.abs((projectAlongM(route, p) ?? 0) - (projectAlongM(route, sc.motion(i * 1000)) ?? 0)));
  });
  const nisTrips = pubs.filter((p) => p.nisScore > NIS_THRESHOLD).length;
  return {
    crossP95: p95(cross),
    alongP95: p95(along),
    nisTripRate: pubs.length ? nisTrips / pubs.length : 0,
    spoofs: pubs.filter((p) => p.spoofFlag).length,
    n: pubs.length,
  };
}

describe('D3 sigma sweep', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('sweeps accel x yaw sigma over S1/S3/S7/S12 (IMU) and reports winners', async () => {
    const scs = ['S1', 'S3', 'S7', 'S12'].map((n) => SINGLE.find((s) => s.name.startsWith(n))!);
    const rows: Array<{ a: number; w: number; score: number; cross: number; along: number; nis: number; spoofs: number }> = [];
    // Production baseline (Q[10]=0.01 -> sigma_a=0.1, Q[15]=4 -> sigma_w=2) plus
    // the requested grid.
    for (const a of [0.1, 1, 2, 3, 4, 6]) {
      for (const w of a === 0.1 ? [2] : [20, 40, 60, 90]) {
        let cross = 0;
        let along = 0;
        let nisTrips = 0;
        let spoofs = 0;
        let n = 0;
        for (const sc of scs) {
          // eslint-disable-next-line no-await-in-loop -- deterministic
          const r = await run(sc, 11, a, w);
          cross += r.crossP95;
          along += r.alongP95;
          nisTrips += r.nisTripRate * r.n;
          spoofs += r.spoofs;
          n += r.n;
        }
        rows.push({
          a, w,
          cross: Math.round((cross / scs.length) * 100) / 100,
          along: Math.round((along / scs.length) * 100) / 100,
          nis: Math.round((nisTrips / Math.max(1, n)) * 1000) / 10,
          spoofs,
          score: Math.round((cross + along) * 100) / 100,
        });
      }
    }
    const eligible = rows.filter((r) => r.nis <= 2 && r.spoofs === 0);
    const best = eligible.sort((x, y) => x.score - y.score)[0];
    // eslint-disable-next-line no-console -- the sweep table is the artifact
    console.log(
      '\nD3 sweep (mean cross/along p95 in m, NIS trip %)\n' +
        rows.map((r) => `a=${r.a} w=${r.w} cross=${r.cross} along=${r.along} score=${r.score} nis=${r.nis}% spoofs=${r.spoofs}`).join('\n') +
        `\nBEST eligible: a=${best?.a} w=${best?.w} score=${best?.score} (NIS ${best?.nis}%, spoofs ${best?.spoofs})`,
    );
    expect(rows).toHaveLength(21);
  }, 300_000);
});
