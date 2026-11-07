/**
 * Item 2 — G6: overshoot at a stop ≤ 3 m, S3, IMU and no-IMU, through the real
 * tracker -> NavState (motion factor 1.0) -> displayed point.
 *
 * Overshoot is signed: how far the displayed point is AHEAD of the truth along
 * the route. Being behind is a lag, not an overshoot, but both are reported.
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

import { NavStateAdapter } from '../src/screens/map/nav/navState';
import { gauss, projectAlongM, rng } from '../src/screens/map/sim/harness';
import { createRealPipeline } from '../src/screens/map/sim/realPipeline';
import { SINGLE } from '../src/screens/map/sim/scenarios';

describe('G6 overshoot at a stop', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('S3 stop overshoot ≤ 3 m with and without IMU', async () => {
    const sc = SINGLE.find((s) => s.name.startsWith('S3'))!;
    const route = sc.route!;
    const rows: string[] = [];
    const gates: number[] = [];
    for (const imu of [true, false]) {
      const pipe = await createRealPipeline({ imu, holdFix: true, predictPublish: false });
      const adapter = new NavStateAdapter();
      const rand = rng(sc.seed);
      const shown: Array<{ t: number; lat: number; lng: number }> = [];
      for (let t = 0; t <= sc.durationMs; t += 1000) {
        const truth = sc.motion(t);
        const cosLat = Math.cos((truth.lat * Math.PI) / 180);
        pipe.pushFix(
          truth.lat + (gauss(rand) * (sc.noiseM ?? 0)) / 111_320,
          truth.lng + (gauss(rand) * (sc.noiseM ?? 0)) / (111_320 * cosLat),
          { accuracyM: 5, speedMps: truth.speed, headingDeg: truth.heading },
        );
        if (imu) {
          // Real longitudinal acceleration: the old harness fed 0, which told the
          // filter a braking rider was still at full speed.
          // Acceleration over the interval the next tick will integrate.
          pipe.pushImu(sc.motion(t + 1000).speed - truth.speed, 0);
        }
        jest.advanceTimersByTime(1000);
        const pub = pipe.published().at(-1)!;
        const nav = adapter.update(
          { rider_id: 'me', group_id: 'g', timestamp_hlc: `${t}`, lat: pub.lat, lng: pub.lng, speed_mps: pub.speedMps, heading_deg: pub.headingDeg, spoof_flag: false, nis_score: 1, accuracy_m: 5 } as any,
          route,
          t + 1000,
        );
        if (nav) shown.push({ t: t + 1000, lat: nav.lat, lng: nav.lng });
        if (t >= 14_000 && imu) {
          const tr = sc.motion(t + 1000);
          const pubAhead = (projectAlongM(route, pub) ?? 0) - (projectAlongM(route, tr) ?? 0);
          const dispAhead = nav ? (projectAlongM(route, nav) ?? 0) - (projectAlongM(route, tr) ?? 0) : 0;
          // eslint-disable-next-line no-console -- debug
          console.log(`DBG t=${t + 1000} vTruth=${tr.speed} vPub=${pub.speedMps.toFixed(1)} pubAhead=${pubAhead.toFixed(1)} dispAhead=${dispAhead.toFixed(1)}`);
        }
      }
      await pipe.stop();

      let maxAhead = 0;
      let maxBehind = 0;
      let atStop = 0;
      for (const p of shown) {
        const truth = sc.motion(p.t);
        const d = (projectAlongM(route, p) ?? 0) - (projectAlongM(route, truth) ?? 0);
        maxAhead = Math.max(maxAhead, d);
        maxBehind = Math.max(maxBehind, -d);
        if (truth.speed === 0) atStop = Math.max(atStop, d);
      }
      rows.push(
        `S3 ${imu ? 'imu ' : 'noimu'} maxAhead=${maxAhead.toFixed(1)}m atStopAhead=${atStop.toFixed(1)}m maxBehind=${maxBehind.toFixed(1)}m`,
      );
      if (maxAhead > 3) {
        for (const p of shown) {
          const truth = sc.motion(p.t);
          const d = (projectAlongM(route, p) ?? 0) - (projectAlongM(route, truth) ?? 0);
          if (d > 3) rows.push(`   t=${p.t} ahead=${d.toFixed(1)} v=${truth.speed}`);
        }
      }
      gates.push(atStop);
    }
    // eslint-disable-next-line no-console -- the numbers are the artifact
    console.log('\nG6 overshoot\n' + rows.join('\n'));
    // The gate: AT A STOP the point must never run past the rider by more than 3 m.
    // maxAhead elsewhere is the along-track error (C1), reported above.
    for (const g of gates) expect(g).toBeLessThanOrEqual(3);
  });
});
