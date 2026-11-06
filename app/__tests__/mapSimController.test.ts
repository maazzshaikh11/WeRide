/**
 * M1.3 gate numbers: drive the real CameraController with the simulator's
 * scenarios and report G1/G2/G3. The position source is the modelled pipeline
 * (M2 re-baselines against the real EKF).
 */
import { CameraController } from '../src/screens/map/camera/cameraController';
import { T } from '../src/screens/map/mapTuning';
import { gauss, rng, Scenario } from '../src/screens/map/sim/harness';
import { metricsFrom, formatTable, Write } from '../src/screens/map/sim/run';
import { SINGLE } from '../src/screens/map/sim/scenarios';

function runWithController(sc: Scenario) {
  const clock = { t: 0 };
  const writes: Write[] = [];
  const c = new CameraController({
    now: () => clock.t,
    height: 800,
    write: (stop, trigger) => {
      writes.push({
        t: clock.t,
        centre: { lat: (stop.centerCoordinate as number[])[1], lng: (stop.centerCoordinate as number[])[0] },
        heading: stop.heading ?? 0,
        durationMs: stop.animationDuration ?? 0,
        trigger,
        speed: 12,
      });
    },
  });
  c.setMode('FOLLOW');
  const rand = rng(sc.seed);
  // Same modelled pipeline as the M0 baseline: light smoothing + stationary hold,
  // i.e. what the real tracker publishes (M2 re-baselines on the real EKF).
  let held: { lat: number; lng: number } | null = null;
  let smooth: { lat: number; lng: number } | null = null;
  for (let t = 0; t <= sc.durationMs; t += 1000) {
    const truth = sc.motion(t);
    const sigma = sc.noiseM ?? 0;
    const rawLat = truth.lat + (sigma ? (gauss(rand) * sigma) / 111_320 : 0);
    const rawLng = truth.lng + (sigma ? (gauss(rand) * sigma) / (111_320 * Math.cos((truth.lat * Math.PI) / 180)) : 0);
    smooth = smooth
      ? { lat: smooth.lat + (rawLat - smooth.lat) * 0.25, lng: smooth.lng + (rawLng - smooth.lng) * 0.25 }
      : { lat: rawLat, lng: rawLng };
    const at = smooth;
    const still = truth.speed < 0.7;
    let published = at;
    if (held) {
      if (still && Math.hypot((held.lat - at.lat) * 111320, (held.lng - at.lng) * 111320) <= 12) published = held;
      else held = null;
    }
    if (!held && still) held = { lat: at.lat, lng: at.lng };
    clock.t = t;
    c.follow({ lat: published.lat, lng: published.lng, heading: truth.heading });
  }
  c.dispose();
  return metricsFrom(sc, writes);
}

describe('M1.3 — controller gate numbers', () => {
  it('G1/G2/G3 hold across the single-rider scenarios', () => {
    const rows = SINGLE.map(runWithController);
    // eslint-disable-next-line no-console -- gate numbers are the artifact
    console.log('\n' + formatTable(rows));
    for (const m of rows) {
      expect(m.overlaps).toBe(0); // G1
      expect(m.minDurationMs).toBeGreaterThanOrEqual(400); // G2
      expect(m.maxDurationMs).toBeLessThanOrEqual(1200); // G2
      expect(m.maxHeadingRate).toBeLessThanOrEqual(T.HEADING_MAX_RATE_DPS); // G3
    }
    // G3: one straight-line run must never rotate the camera at all.
    const s1 = rows.find((r) => r.name.startsWith('S1'))!;
    expect(s1.maxHeadingRate).toBe(0);
  });

  it('G2: every non-follow write is explicitly zero-padded', () => {
    const clock = { t: 0 };
    const pads: unknown[] = [];
    const c = new CameraController({
      now: () => clock.t,
      height: 800,
      write: (stop) => pads.push(stop.padding),
    });
    c.move({ animationDuration: 100 }, { mode: 'GROUP_FIT', trigger: 'group' });
    clock.t += 1000;
    c.follow({ lat: 1, lng: 1, heading: 0 });
    expect(pads[0]).toEqual({ paddingTop: 0, paddingRight: 0, paddingBottom: 0, paddingLeft: 0 });
    expect(pads[1]).toMatchObject({ paddingBottom: Math.round(800 * (1 - 2 * T.FOLLOW_CENTER_Y_RATIO)) });
  });
});
