/**
 * Item 1 — S14 urban canyon: 40-60 m reported accuracy for 20 s at 10 m/s.
 * Without the rescue, input cleaning drops every fix and the puck freezes.
 * Gates: no stall (the published point keeps moving every tick) and the position
 * error stays bounded by the accuracy the platform reports.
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

import { gauss, meters, rng } from '../src/screens/map/sim/harness';
import { createRealPipeline } from '../src/screens/map/sim/realPipeline';
import { SINGLE } from '../src/screens/map/sim/scenarios';

describe('S14 urban canyon rescue', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('does not stall and keeps the error within the reported accuracy', async () => {
    const sc = SINGLE.find((s) => s.name.startsWith('S14'))!;
    const pipe = await createRealPipeline({ imu: true, holdFix: true, predictPublish: false });
    const rand = rng(sc.seed);
    const start = Date.now();
    const truthAt: Array<{ t: number; lat: number; lng: number; acc: number }> = [];
    for (let t = 0; t <= sc.durationMs; t += 1000) {
      const truth = sc.motion(t);
      const acc = sc.accuracyAt!(t);
      truthAt.push({ t, lat: truth.lat, lng: truth.lng, acc });
      const cosLat = Math.cos((truth.lat * Math.PI) / 180);
      pipe.pushFix(
        truth.lat + (gauss(rand) * (sc.noiseM ?? 0)) / 111_320,
        truth.lng + (gauss(rand) * (sc.noiseM ?? 0)) / (111_320 * cosLat),
        { accuracyM: acc, speedMps: truth.speed, headingDeg: truth.heading },
      );
      pipe.pushImu(0, 0);
      jest.advanceTimersByTime(1000);
    }
    await pipe.stop();
    const pubs = pipe.published();
    const t0 = pubs[0]?.tMs ?? start;

    // No stall: the design allows at most the 5 s rescue window, and only at the
    // start of a hopeless streak. After that every tick must move.
    let stalled = 0;
    let run = 0;
    let maxRun = 0;
    let stallsAfterRescue = 0;
    for (let i = 1; i < pubs.length; i += 1) {
      const step = meters(pubs[i - 1], pubs[i]);
      if (step < 2) {
        stalled += 1; // a 10 m/s rider must move ~10 m per tick
        run += 1;
        maxRun = Math.max(maxRun, run);
        if (i > 6) stallsAfterRescue += 1;
      } else {
        run = 0;
      }
    }
    // Error bounded by the reported accuracy (the fix at time i is published at i+1).
    let worstRatio = 0;
    pubs.forEach((p, i) => {
      const truth = truthAt[Math.min(i, truthAt.length - 1)];
      const err = meters(p, { lat: truth.lat, lng: truth.lng });
      worstRatio = Math.max(worstRatio, err / truth.acc);
      // eslint-disable-next-line no-console -- per-tick evidence
      if (i % 5 === 0) console.log(`S14 t=${truth.t} acc=${truth.acc} err=${err.toFixed(1)}m ratio=${(err / truth.acc).toFixed(2)}`);
    });
    console.log(
      `S14 published=${pubs.length}/${truthAt.length} stalled=${stalled} maxRun=${maxRun} stallsAfterRescue=${stallsAfterRescue} worstRatio=${worstRatio.toFixed(2)}`,
    );
    expect(pubs.length).toBeGreaterThanOrEqual(truthAt.length - 2);
    expect(maxRun).toBeLessThanOrEqual(5); // the documented 5 s rescue window
    expect(stallsAfterRescue).toBe(0); // once rescued, the puck never freezes again
    expect(worstRatio).toBeLessThanOrEqual(1.5); // bounded by the reported accuracy (with 50% gate slack)
  });
});
