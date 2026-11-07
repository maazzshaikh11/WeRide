/**
 * C4b — the REAL integrated path: TrackingService → NavStateAdapter (snap +
 * motionTrack) → follow camera target. `predictPublish` is OFF, matching the
 * field configuration. Tracking-output and displayed-output errors are reported
 * separately (they are different metrics).
 */
import { CameraController } from '../src/screens/map/camera/cameraController';
import { NavStateAdapter } from '../src/screens/map/nav/navState';
import { gauss, makeDrift, offSegmentM, projectAlongM, rng, Scenario } from '../src/screens/map/sim/harness';
import { createRealPipeline } from '../src/screens/map/sim/realPipeline';
import { SINGLE } from '../src/screens/map/sim/scenarios';

jest.mock('react-native-geolocation-service', () => ({ requestAuthorization: jest.fn(async () => 'granted'), watchPosition: jest.fn(), clearWatch: jest.fn() }), { virtual: true });
jest.mock('react-native-sensors', () => ({ accelerometer: { subscribe: jest.fn() }, gyroscope: { subscribe: jest.fn() }, setUpdateIntervalForType: jest.fn() }), { virtual: true });

const p95 = (v: number[]) => {
  const s = [...v].sort((a, b) => a - b);
  return s.length ? Math.round(s[Math.min(s.length - 1, Math.floor(s.length * 0.95))] * 10) / 10 : 0;
};
const p50 = (v: number[]) => {
  const s = [...v].sort((a, b) => a - b);
  return s.length ? Math.round(s[Math.floor(s.length / 2)] * 10) / 10 : 0;
};

async function integrate(sc: Scenario, navOn: boolean) {
  const pipe = await createRealPipeline({ imu: true, predictPublish: false, holdFix: true });
  const rand = rng(sc.seed);
  const drift = makeDrift(sc, rng(sc.seed ^ 0x5f3a));
  const adapter = new NavStateAdapter();
  const clock = { t: 0 };
  const targets: Array<{ t: number; lat: number; lng: number }> = [];
  const published: Array<{ t: number; lat: number; lng: number }> = [];
  const cam = new CameraController({ now: () => clock.t, height: 800, write: () => undefined });

  for (let t = 0; t <= sc.durationMs; t += 1000) {
    const truth = sc.motion(t);
    const sigma = sc.noiseM ?? 0;
    const dr = sc.drift ? drift(t, 1) : { dLatM: 0, dLngM: 0 };
    const cosLat = Math.cos((truth.lat * Math.PI) / 180);
    pipe.pushFix(
      truth.lat + (dr.dLatM + (sigma ? gauss(rand) * sigma : 0)) / 111_320,
      truth.lng + (dr.dLngM + (sigma ? gauss(rand) * sigma : 0)) / (111_320 * cosLat),
      { accuracyM: 5, speedMps: truth.speed, headingDeg: truth.heading },
    );
    pipe.pushImu(0, 0);
    clock.t = t + 1000;
    jest.advanceTimersByTime(1000);
    const pub = pipe.published().at(-1)!;
    published.push({ t: clock.t, lat: pub.lat, lng: pub.lng });
    if (navOn) {
      const nav = adapter.update(
        { rider_id: 'me', group_id: 'g', timestamp_hlc: `${t}`, lat: pub.lat, lng: pub.lng, speed_mps: pub.speedMps, heading_deg: pub.headingDeg, spoof_flag: false, nis_score: 1, accuracy_m: 5 } as any,
        sc.route ?? null,
        clock.t,
      );
      if (nav) {
        cam.follow({ lat: nav.target.lat, lng: nav.target.lng, heading: nav.heading });
        // The DISPLAYED point is the chased marker position; the camera target is
        // the one-interval prediction it animates to (not a second estimator).
        targets.push({ t: clock.t, lat: nav.lat, lng: nav.lng });
      }
    } else {
      targets.push({ t: clock.t, lat: pub.lat, lng: pub.lng });
    }
  }
  await pipe.stop();
  cam.dispose();

  const route = sc.route ?? null;
  const err = (pts: Array<{ t: number; lat: number; lng: number }>) => {
    const along: number[] = [];
    const cross: number[] = [];
    // Per-tick speed-relative allowance, NOT a cruise-speed constant: the limit at
    // a stop is 1 m, at 15 m/s it is 5.5 m. Violations are counted per tick.
    let violations = 0;
    let maxExcess = 0;
    let maxAbs = 0;
    for (const p of pts) {
      const truth = sc.motion(p.t);
      if (!route) continue;
      const e = Math.abs((projectAlongM(route, p) ?? 0) - (projectAlongM(route, truth) ?? 0));
      along.push(e);
      const limit = truth.speed * 0.3 + 1;
      maxAbs = Math.max(maxAbs, e);
      if (e > limit) {
        violations += 1;
        maxExcess = Math.max(maxExcess, e - limit);
      }
      let best = Infinity;
      for (let i = 1; i < route.length; i += 1) best = Math.min(best, offSegmentM(p, { lat: route[i - 1][0], lng: route[i - 1][1] }, { lat: route[i][0], lng: route[i][1] }));
      cross.push(best);
    }
    return {
      alongP50: p50(along), alongP95: p95(along), alongMax: Math.round(maxAbs * 10) / 10,
      crossP50: p50(cross), crossP95: p95(cross), crossMax: Math.round(Math.max(...cross, 0) * 10) / 10,
      violations, maxExcess: Math.round(maxExcess * 10) / 10, n: pts.length,
    };
  };
  return { published: err(published), displayed: err(targets) };
}

describe('C4b integrated path', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('reports tracking vs displayed errors for S1/S11/S13 with the pipeline on and off', async () => {
    const rows: string[] = [];
    for (const name of ['S1', 'S11', 'S13']) {
      const sc = SINGLE.find((x) => x.name.startsWith(name))!;
      for (const on of [true, false]) {
        // eslint-disable-next-line no-await-in-loop -- deterministic
        const r = await integrate(sc, on);
        rows.push(
          `${name} ${on ? 'nav' : 'raw'} published(along p50/p95/max ${r.published.alongP50}/${r.published.alongP95}/${r.published.alongMax} viol ${r.published.violations}/${r.published.n} excess ${r.published.maxExcess}) ` +
            `displayed(along ${r.displayed.alongP50}/${r.displayed.alongP95}/${r.displayed.alongMax} viol ${r.displayed.violations}/${r.displayed.n} excess ${r.displayed.maxExcess}, cross ${r.displayed.crossP50}/${r.displayed.crossP95}, max ${r.displayed.crossMax})`,
        );
      }
    }
    // eslint-disable-next-line no-console -- the acceptance table is the artifact
    console.log('\nC4b integrated\n' + rows.join('\n'));
    expect(rows).toHaveLength(6);
  });
});
