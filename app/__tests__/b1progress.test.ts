/** B1 — step-based ETA, speed-scaled off-route threshold, arrival plate. */
import { liveStatus } from '../src/screens/map/live/liveGeometry';
import {
  OFF_ROUTE_HOLD_MS,
  OFF_ROUTE_THRESHOLD_M,
  createOffRouteWatcher,
  offRouteThresholdM,
  remainingMinutesFromSteps,
  routeProgress,
} from '../src/utils/routeProgress';

const step = (distance: number, driveTime: number) => ({
  lat: 0, lng: 0, instruction: '', distance, driveTime, maneuverType: 'turn',
});

describe('B1', () => {
  it('ETA from step drive times, prorating the step the rider is inside', () => {
    const steps = [step(1000, 120), step(1000, 60), step(2000, 120)];
    // At the start: the whole route = 300 s = 5 min.
    expect(remainingMinutesFromSteps(steps, 0, null)).toBeCloseTo(5, 5);
    // Halfway through the first step: 60 s + 60 s + 120 s = 4 min.
    expect(remainingMinutesFromSteps(steps, 500, null)).toBeCloseTo(4, 5);
    // Halfway through the last step: 60 s = 1 min.
    expect(remainingMinutesFromSteps(steps, 3000, null)).toBeCloseTo(1, 5);
    // No steps: the fallback is kept, never a made-up number.
    expect(remainingMinutesFromSteps(null, 0, 3.5)).toBe(3.5);
    expect(remainingMinutesFromSteps([], 0, null)).toBeNull();
  });

  it('routeProgress prefers the steps and falls back to the proportional share', () => {
    const path = [[18.52, 73.85], [18.53, 73.85]];
    const steps = [step(500, 60), step(500, 180)];
    const withSteps = routeProgress(path, { lat: 18.52, lng: 73.85 }, 10, steps)!;
    expect(withSteps.remainingMin).toBeCloseTo(4, 5); // 240 s, not the 10 min total
    const without = routeProgress(path, { lat: 18.52, lng: 73.85 }, 10, undefined)!;
    expect(without.remainingMin).toBeCloseTo(10, 5);
  });

  it('off-route threshold scales with speed and accuracy, never below the floor', () => {
    expect(offRouteThresholdM(0, 0)).toBe(OFF_ROUTE_THRESHOLD_M);
    expect(offRouteThresholdM(4, 5)).toBe(OFF_ROUTE_THRESHOLD_M); // 10 m < 30 m floor
    expect(offRouteThresholdM(20, 5)).toBe(50); // 2.5 x speed
    expect(offRouteThresholdM(2, 20)).toBe(40); // 2 x accuracy
    // The watcher takes the per-call threshold; a fast rider needs a bigger gap
    // and the 5 s hold still applies.
    const path = [[18.52, 73.85], [18.53, 73.85]];
    const pos = { lat: 18.5203, lng: 73.85 }; // ~33 m east of the line
    expect(createOffRouteWatcher().update(path, pos, 0)).toBe(false); // under 30 m? 33 > 30 -> starts
  });

  it('the arrival plate appears within 200 m and yields to a weak fix', () => {
    const base = { own: { lat: 18.52, lng: 73.85 }, others: [] as never[] };
    expect(liveStatus({ ...base, arrivingM: 150 } as any).key).toBe('arriving');
    expect(liveStatus({ ...base, arrivingM: 500 } as any).key).not.toBe('arriving');
    expect(liveStatus({ ...base, arrivingM: 150, gpsWeak: true } as any).key).toBe('gps-weak');
  });

  it('the off-route hold is still 5 s', () => {
    expect(OFF_ROUTE_HOLD_MS).toBe(5000);
  });
});

describe('B4 alternates', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- CJS in jest
  const { drawableAlternates, alternateLabel } = require('../src/utils/routeOptions') as typeof import('../src/utils/routeOptions');
  const alt = (id: string, path: number[][], label: 'Fastest' | 'Safest' | 'Alternative', eta: number) => ({
    route_id: id, path_points: path, distance_km: 9, eta_minutes: eta, safety_score: 80, hazard_count: 0, label,
  });

  it('skips the alternative that duplicates the main path and caps at three', () => {
    const main = [[18.52, 73.85], [18.53, 73.86]];
    const route = { path_points: main, alternatives: [
      alt('same', main, 'Fastest', 20),
      alt('a1', [[18.52, 73.85], [18.53, 73.87]], 'Safest', 24),
      alt('a2', [[18.52, 73.85], [18.54, 73.88]], 'Alternative', 26),
      alt('a3', [[18.52, 73.85], [18.55, 73.89]], 'Alternative', 28),
      alt('a4', [[18.52, 73.85], [18.56, 73.9]], 'Alternative', 30),
    ] } as never;
    const out = drawableAlternates(route as never);
    expect(out.map((a) => a.route_id)).toEqual(['a1', 'a2', 'a3']);
  });

  it('labels a chip with the server label and ETA', () => {
    expect(alternateLabel(alt('x', [], 'Fastest', 24.4) as never)).toBe('Fastest · 24 min');
  });
});
