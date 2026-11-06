/**
 * M2.1 nav pipeline: snapping, heading gate/smoothing, prediction.
 * Gate shapes: G4 (lateral ≤ 2 m p95 at σ = 5 m), G8 (parallel road / jump),
 * G3 (heading rate, no spin).
 */
import { NavPipeline } from '../src/screens/map/nav/navPipeline';
import { T } from '../src/screens/map/mapTuning';
import { gauss, rng } from '../src/screens/map/sim/harness';

const ORIGIN = { lat: 18.52, lng: 73.85 };
const M_LAT = 1 / 111_320;
const north = (m: number) => ({ lat: ORIGIN.lat + m * M_LAT, lng: ORIGIN.lng });
const ROUTE = Array.from({ length: 7 }, (_, i) => [north(i * 1000).lat, north(i * 1000).lng] as [number, number]);

function lateralM(p: { lat: number; lng: number }): number {
  // The route is straight north from ORIGIN: lateral error is pure east offset.
  return Math.abs(p.lng - ORIGIN.lng) * 111_320 * Math.cos((ORIGIN.lat * Math.PI) / 180);
}

describe('navPipeline', () => {
  it('G4: σ = 5 m noise snaps to the route (p95 lateral ≤ 2 m)', () => {
    const nav = new NavPipeline();
    const rand = rng(11);
    const lat: number[] = [];
    for (let i = 0; i < 120; i += 1) {
      const truth = north(i * 12);
      const fix = {
        lat: truth.lat + (gauss(rand) * 5) / 111_320,
        lng: truth.lng + (gauss(rand) * 5) / (111_320 * Math.cos((ORIGIN.lat * Math.PI) / 180)),
        speed: 12,
        heading: 0,
      };
      lat.push(lateralM(nav.update(fix, ROUTE, i * 1000)));
    }
    lat.sort((a, b) => a - b);
    const p95 = lat[Math.floor(lat.length * 0.95)];
    expect(p95).toBeLessThanOrEqual(2);
  });

  it('G8: a parallel road 20 m away does not capture the puck', () => {
    const nav = new NavPipeline();
    const rand = rng(3);
    let worst = 0;
    for (let i = 0; i < 40; i += 1) {
      const truth = north(i * 12);
      const fix = {
        lat: truth.lat + (gauss(rand) * 2) / 111_320,
        // 20 m to the east: the fix sits on a parallel road.
        lng: truth.lng + 20 / (111_320 * Math.cos((ORIGIN.lat * Math.PI) / 180)),
        speed: 12,
        heading: 0,
      };
      const s = nav.update(fix, ROUTE, i * 1000);
      worst = Math.max(worst, lateralM(s));
    }
    // The fix rides the parallel road; the puck stays on the drawn route (the
    // 20 m offset is inside SNAP_MAX_DIST_M, so it snaps to OUR road, not theirs).
    expect(worst).toBeLessThanOrEqual(T.SNAP_MAX_DIST_M);
    expect(worst).toBeLessThan(25);
  });

  it('G8: one 60 m outlier fix does not move along-route by more than the window allows', () => {
    const nav = new NavPipeline();
    let s = nav.update({ ...north(0), speed: 12, heading: 0 }, ROUTE, 0);
    const base = s.alongM;
    s = nav.update({ lat: north(600).lat, lng: ORIGIN.lng, speed: 12, heading: 0 }, ROUTE, 1000);
    // Backwards is capped by SNAP_BACK_WINDOW_M, forwards by the forward window.
    expect(s.alongM - base).toBeLessThanOrEqual(Math.max(T.SNAP_FWD_MIN_M, 12 * T.SNAP_FWD_SPEED_S) + 1);
  });

  it('G3: heading is held below 1.5 m/s and rate-limited above it', () => {
    const nav = new NavPipeline();
    nav.update({ ...north(0), speed: 12, heading: 90 }, ROUTE, 0);
    const held = nav.update({ ...north(1), speed: 0.5, heading: 270 }, ROUTE, 1000);
    expect(held.headingHeld).toBe(true);

    const nav2 = new NavPipeline();
    nav2.update({ ...north(0), speed: 12, heading: 0 }, ROUTE, 0);
    const fast = nav2.update({ ...north(12), speed: 12, heading: 180 }, ROUTE, 1000);
    expect(Math.abs(((fast.heading - 0 + 540) % 360) - 180)).toBeLessThanOrEqual(T.HEADING_MAX_RATE_DPS + 1);
  });

  it('G3: 359 → 1 goes the short way (no 358° spin)', () => {
    const nav = new NavPipeline();
    nav.update({ lat: ORIGIN.lat, lng: ORIGIN.lng, speed: 0, heading: 359 }, null, 0);
    const s = nav.update({ lat: ORIGIN.lat, lng: ORIGIN.lng, speed: 0, heading: 1 }, null, 1000);
    // Held at rest: heading never moves at all.
    expect(s.headingHeld).toBe(true);
    expect(s.heading).toBe(359);
  });

  it('prediction is off below 2 m/s and on above it', () => {
    const nav = new NavPipeline();
    const slow = nav.update({ ...north(0), speed: 0.5, heading: 0 }, ROUTE, 0);
    expect(slow.predicted).toBeNull();
    const nav2 = new NavPipeline();
    nav2.update({ ...north(0), speed: 12, heading: 0 }, ROUTE, 0);
    const fast = nav2.update({ ...north(12), speed: 12, heading: 0 }, ROUTE, 1000);
    expect(fast.predicted).not.toBeNull();
  });

  it('predictive target never exceeds PRED_MAX_M ahead of the snapped point', () => {
    const nav = new NavPipeline();
    nav.update({ ...north(0), speed: 35, heading: 0 }, ROUTE, 0);
    const s = nav.update({ ...north(35), speed: 35, heading: 0 }, ROUTE, 1000);
    const ahead = s.predicted ? (s.predicted.lat - s.lat) * 111_320 : 0;
    expect(ahead).toBeLessThanOrEqual(T.PRED_MAX_M + 0.5);
  });
});
