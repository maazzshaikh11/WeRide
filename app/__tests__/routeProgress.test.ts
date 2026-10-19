import { formatTurnDistance, isStraightLineEstimate, nextTurn, routeProgress } from '../src/utils/routeProgress';

describe('isStraightLineEstimate', () => {
  it('flags exactly the degraded [origin, destination] signature', () => {
    expect(isStraightLineEstimate([[18.4, 70.0], [19.2, 72.9]])).toBe(true);
    expect(isStraightLineEstimate([{ lat: 18.4, lng: 70.0 }, { lat: 19.2, lng: 72.9 }])).toBe(true);
  });
  it('road geometry (3+ points) is not an estimate', () => {
    expect(isStraightLineEstimate([[0, 0], [0, 0.04], [0, 0.089932]])).toBe(false);
  });
  it('missing or sub-route paths are not estimates (callers show dashes)', () => {
    expect(isStraightLineEstimate(null)).toBe(false);
    expect(isStraightLineEstimate(undefined)).toBe(false);
    expect(isStraightLineEstimate([])).toBe(false);
    expect(isStraightLineEstimate([[0, 0]])).toBe(false);
  });
});

describe('routeProgress', () => {
  // Straight 10 km path: (0,0) → (0, ~0.0899°).
  const path = [
    [0, 0],
    [0, 0.089932],
  ];
  it('returns null without a path or a position', () => {
    expect(routeProgress(null, { lat: 0, lng: 0 }, 20)).toBeNull();
    expect(routeProgress(path, null, 20)).toBeNull();
    expect(routeProgress([[0, 0]], { lat: 0, lng: 0 }, 20)).toBeNull();
  });
  it('at the start the whole route (and ETA) remains', () => {
    const p = routeProgress(path, { lat: 0, lng: 0 }, 20)!;
    expect(p.totalKm).toBeCloseTo(10, 0);
    expect(p.coveredKm).toBeCloseTo(0, 1);
    expect(p.remainingKm).toBeCloseTo(10, 0);
    expect(p.remainingMin).toBeCloseTo(20, 0);
  });
  it('halfway along, half remains (the 30 km ride case shrinks as you ride)', () => {
    const p = routeProgress(path, { lat: 0, lng: 0.044966 }, 20)!;
    expect(p.coveredKm).toBeCloseTo(5, 0);
    expect(p.remainingKm).toBeCloseTo(5, 0);
    expect(p.remainingMin).toBeCloseTo(10, 0);
  });
  it('past the destination clamps to zero, never negative', () => {
    const p = routeProgress(path, { lat: 0, lng: 0.2 }, 20)!;
    expect(p.remainingKm).toBe(0);
    expect(p.remainingMin).toBe(0);
  });
  it('no ETA in, no ETA out', () => {
    expect(routeProgress(path, { lat: 0, lng: 0 }, null)?.remainingMin).toBeNull();
  });
});

describe('nextTurn (turn-by-turn)', () => {
  // A due-north path, ~4.45 km long (1e-4 deg ≈ 11.1 m).
  const path = [[0, 0], [0.04, 0]];
  const stepAt = (lat: number, payload: any) => ({ lat, lng: 0, ...payload });
  const steps = () => [
    stepAt(0.0005, { instruction: 'Drive south.', distance: 60, driveTime: 20, maneuverType: 'depart' }),
    stepAt(0.001, { instruction: 'Turn right onto Ghodbunder Road', distance: 400, driveTime: 60, maneuverType: 'turn', modifier: 'right', name: 'Ghodbunder Road' }),
  ];

  it('returns null without steps, a path, or a position', () => {
    expect(nextTurn(path, { lat: 0, lng: 0 }, [])).toBeNull();
    expect(nextTurn(path, { lat: 0, lng: 0 }, null)).toBeNull();
    expect(nextTurn(null, { lat: 0, lng: 0 }, steps())).toBeNull();
    expect(nextTurn(path, null, steps())).toBeNull();
  });

  it('picks the first maneuver still ahead (depart skipped) with the distance to it', () => {
    const g = nextTurn(path, { lat: 0, lng: 0 }, steps())!;
    expect(g.step.instruction).toBe('Turn right onto Ghodbunder Road');
    expect(g.distanceM).toBeGreaterThan(50); // ~111 m at lat 0.001
    expect(g.distanceM).toBeLessThan(400);
    expect(g.now).toBe(false);
  });

  it('says "now" when the rider is within ~30 m of the maneuver', () => {
    const g = nextTurn(path, { lat: 0.0009, lng: 0 }, steps())!;
    expect(g.distanceM).toBeLessThanOrEqual(30);
    expect(g.now).toBe(true);
  });

  it('moves past a maneuver once it is behind the rider', () => {
    const g = nextTurn(path, { lat: 0.002, lng: 0 }, steps())!;
    expect(g).toBeNull(); // every maneuver is behind — no guidance left to give
  });

  it('the arrival itself becomes the next (and last) maneuver', () => {
    const withArrive = [...steps(), stepAt(0.039, { instruction: 'Your destination is on the right.', distance: 100, driveTime: 10, maneuverType: 'arrive' })];
    const g = nextTurn(path, { lat: 0.02, lng: 0 }, withArrive)!;
    expect(g.step.maneuverType).toBe('arrive');
    expect(g.distanceM).toBeGreaterThan(1500);
    expect(g.distanceM).toBeLessThan(3500);
  });

  it('formats the distance chip honestly', () => {
    expect(formatTurnDistance(5)).toBe('now');
    expect(formatTurnDistance(30)).toBe('now');
    expect(formatTurnDistance(250)).toBe('in 250 m');
    expect(formatTurnDistance(1249)).toBe('in 1.2 km');
  });
});
