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
  it('S15: a rider crossing the route at 90 degrees is never captured by it', async () => {
    const sc = SINGLE.find((s) => s.name.startsWith('S15'))!;
    const route = sc.route!;
    const pipe = await createRealPipeline({ imu: true, holdFix: true, predictPublish: true });
    const adapter = new NavStateAdapter();
    const rows: Array<{ t: number; err: number; cross: number }> = [];
    for (let t = 0; t <= sc.durationMs; t += 1000) {
      const truth = sc.motion(t);
      pipe.pushFix(truth.lat, truth.lng, { accuracyM: 5, speedMps: 8, headingDeg: 90 });
      pipe.pushImu(0, 0);
      jest.advanceTimersByTime(1000);
      const pub = pipe.published().at(-1)!;
      const nav = adapter.update(
        { rider_id: 'me', group_id: 'g', timestamp_hlc: `${t}`, lat: pub.lat, lng: pub.lng, speed_mps: pub.speedMps, heading_deg: pub.headingDeg, spoof_flag: false, nis_score: 1, accuracy_m: 5 } as any,
        route,
        t + 1000,
      );
      if (!nav) continue;
      const nowTruth = sc.motion(t + 1000);
      let cross = Infinity;
      for (let i = 1; i < route.length; i += 1) {
        const a = { lat: route[i - 1][0], lng: route[i - 1][1] };
        const b = { lat: route[i][0], lng: route[i][1] };
        const lat0 = (a.lat * Math.PI) / 180;
        const dx = (b.lng - a.lng) * 111_320 * Math.cos(lat0);
        const dy = (b.lat - a.lat) * 111_320;
        const px = (nav.lng - a.lng) * 111_320 * Math.cos(lat0);
        const py = (nav.lat - a.lat) * 111_320;
        const len2 = dx * dx + dy * dy;
        const k = len2 ? Math.max(0, Math.min(1, (px * dx + py * dy) / len2)) : 0;
        cross = Math.min(cross, Math.hypot(px - k * dx, py - k * dy));
      }
      rows.push({ t: t + 1000, err: meters({ lat: nav.lat, lng: nav.lng }, nowTruth), cross });
    }
    await pipe.stop();
    // Gate: after the first 2 s the puck must follow the rider, not the route.
    const after = rows.filter((r) => r.t > 2000);
    const captured = after.filter((r) => r.cross <= 2.5 && r.err > 10); // on the route while the rider is not
    const worstErr = Math.max(...after.map((r) => r.err));
    // eslint-disable-next-line no-console -- gate evidence
    console.log(`S15 crossing: frames=${rows.length} worstErr=${worstErr.toFixed(1)}m captured=${captured.length} crossMin=${Math.min(...rows.map((r) => r.cross)).toFixed(1)} at=${captured.map((c) => `${c.t}:${c.err.toFixed(1)}`).join(',')}`);
    expect(captured).toHaveLength(0);
  });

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
    // Gate (spec): after the first 2 s, the displayed puck is within 3 m of the
    // rider (i.e. NOT snapped onto the parallel route) for >= 90 % of frames.
    // Published samples are one tick behind: the first one after the 2 s mark is
    // t=3, and t=12 000 belongs to the return leg (the truth is back on the route).
    const after2s = parallel.filter((r) => r.t > 3000 && r.t < 12_000);
    const notCaptured = after2s.filter((r) => r.shownErrM <= 3).length;
    const captured = parallel.filter((r) => r.shownErrM > 10).length;
    // Release: first tick after returning whose shown error is <= 2.5 m.
    const release = back.find((r) => r.shownErrM <= 2.5);
    // eslint-disable-next-line no-console -- the gate numbers are the artifact
    console.log(
      '\nS6 parallel road (20 m east)\n' +
        parallel.map((r) => `  t=${r.t} offRoute=${r.offRouteM} shownErr=${r.shownErrM}`).join('\n') +
        `\n  back on route: ${back.map((r) => `${r.t}:${r.shownErrM}`).join(' ')}` +
        `\n  after2s rows: ${after2s.map((r) => `${r.t}:${r.shownErrM}`).join(' ')}` +
        `\n  after 2 s: ${notCaptured}/${after2s.length} frames within 3 m (${Math.round((notCaptured / Math.max(1, after2s.length)) * 100)}%, gate >= 90%)` +
        `\n  captured while on the parallel road: ${captured}/${parallel.length}` +
        `\n  release after return: ${release ? `${release.t} ms (${release.t - 12_000} ms after re-entry)` : 'never within 20 s'}`,
    );
    // The measurement must exist; whether the snap captures is what the gate reads.
    expect(rows.length).toBeGreaterThan(10);
    expect(notCaptured / Math.max(1, after2s.length)).toBeGreaterThanOrEqual(0.9);
  });
});
