/**
 * S6 (real): a rider actually ON a parallel road 20 m east of the active route
 * for 12 s, then back on the route. Active-route-only snapping is not evidence:
 * this measures whether the snap CAPTURES the wrong road, how far it drags the
 * marker, and how long it takes to release when the rider returns.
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
import { meters } from '../src/screens/map/sim/harness';
import { createRealPipeline } from '../src/screens/map/sim/realPipeline';
import { PARALLEL_ROUTE, SINGLE } from '../src/screens/map/sim/scenarios';

const M_LAT = 1 / 111_320;

describe('S6 parallel-road capture (real pipeline -> NavState)', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('measures capture distance on the parallel road and the release after returning', async () => {
    const sc = SINGLE.find((s) => s.name.startsWith('S1'))!;
    const route = sc.route!;
    const pipe = await createRealPipeline({ imu: true, holdFix: true, predictPublish: false });
    const adapter = new NavStateAdapter();
    const clock = { t: 0 };
    const startLat = PARALLEL_ROUTE[0][0];
    const startLng = PARALLEL_ROUTE[0][1];
    const onRouteLng = route[0][1];

    const rows: Array<{ t: number; offRouteM: number; shownErrM: number }> = [];
    // Same along-route progress throughout: 20 m east on the parallel road, then
    // a single lane change back onto the active route at t = 12 s.
    const truthAt = (ms: number) => {
      const alongM = 8 * ms / 1000;
      const onParallel = ms < 12_000;
      return onParallel
        ? { lat: startLat + alongM * M_LAT, lng: startLng }
        : { lat: startLat + alongM * M_LAT, lng: onRouteLng };
    };
    for (let t = 0; t <= 19_000; t += 1000) {
      const truth = truthAt(t);
      pipe.pushFix(truth.lat, truth.lng, { accuracyM: 5, speedMps: 8, headingDeg: 0 });
      pipe.pushImu(0, 0);
      clock.t = t + 1000;
      jest.advanceTimersByTime(1000);
      const pub = pipe.published().at(-1)!;
      const nav = adapter.update(
        { rider_id: 'me', group_id: 'g', timestamp_hlc: `${t}`, lat: pub.lat, lng: pub.lng, speed_mps: pub.speedMps, heading_deg: pub.headingDeg, spoof_flag: false, nis_score: 1, accuracy_m: 5 } as any,
        route,
        clock.t,
      );
      if (!nav) continue;
      // Compare at the SAME evaluation time: the publication instant (t + 1 s).
      const nowTruth = truthAt(t + 1000);
      const offRouteM = Math.min(...route.map(([lat, lng]) => meters({ lat, lng }, nowTruth)));
      rows.push({ t: clock.t, offRouteM: Math.round(offRouteM * 10) / 10, shownErrM: Math.round(meters({ lat: nav.lat, lng: nav.lng }, nowTruth) * 10) / 10 });
    }
    await pipe.stop();

    const parallel = rows.filter((r) => r.t <= 12_000);
    const back = rows.filter((r) => r.t > 12_000);
    const captured = parallel.filter((r) => r.shownErrM > 10).length;
    // Release: first tick after returning whose shown error is <= 2.5 m.
    const release = back.find((r) => r.shownErrM <= 2.5);
    // eslint-disable-next-line no-console -- the gate numbers are the artifact
    console.log(
      '\nS6 parallel road (20 m east)\n' +
        parallel.map((r) => `  t=${r.t} offRoute=${r.offRouteM} shownErr=${r.shownErrM}`).join('\n') +
        `\n  back on route: ${back.map((r) => `${r.t}:${r.shownErrM}`).join(' ')}` +
        `\n  captured while on the parallel road: ${captured}/${parallel.length}` +
        `\n  release after return: ${release ? `${release.t} ms (${release.t - 12_000} ms after re-entry)` : 'never within 20 s'}`,
    );
    // The measurement must exist; whether the snap captures is what the gate reads.
    expect(rows.length).toBeGreaterThan(10);
    expect(captured).toBeGreaterThan(0); // documents the failure, does not bless it
  });
});
