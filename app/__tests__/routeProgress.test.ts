import { createOffRouteWatcher, deviationFromPath, formatTurnDistance, isStraightLineEstimate, navigationHeading, nextTurn, routeProgress, turnAngleAt, turnIconForAngle } from '../src/utils/routeProgress';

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


// ---------------------------------------------------------------------------
// The turn arrow comes from the GEOMETRY of the drawn route, not from a text field
// ---------------------------------------------------------------------------

describe('turnIconForAngle', () => {
  it('a straight road is straight', () => {
    expect(turnIconForAngle(0)).toBe('aup');
    expect(turnIconForAngle(15)).toBe('aup');
    expect(turnIconForAngle(-18)).toBe('aup');
  });
  it('a positive angle is a right turn, a negative one a left turn', () => {
    expect(turnIconForAngle(45)).toBe('aright');
    expect(turnIconForAngle(90)).toBe('aright');
    expect(turnIconForAngle(-45)).toBe('aleft');
    expect(turnIconForAngle(-90)).toBe('aleft');
  });
  it('a half turn is a u-turn', () => {
    expect(turnIconForAngle(170)).toBe('auturn');
    expect(turnIconForAngle(-170)).toBe('auturn');
  });
});

describe('turnAngleAt (geometry of the drawn route)', () => {
  // North for 1 km, then east for 1 km. The joint is a RIGHT turn.
  const rightPath = [{ lat: 0, lng: 0 }, { lat: 0.01, lng: 0 }, { lat: 0.01, lng: 0.01 }];
  const leftPath = [{ lat: 0, lng: 0 }, { lat: 0.01, lng: 0 }, { lat: 0.01, lng: -0.01 }];
  const straightPath = [{ lat: 0, lng: 0 }, { lat: 0.01, lng: 0 }, { lat: 0.02, lng: 0 }];

  it('a right turn is positive', () => {
    expect(turnAngleAt(rightPath, { lat: 0.01, lng: 0 })!).toBeCloseTo(90, 0);
  });
  it('a left turn is negative', () => {
    expect(turnAngleAt(leftPath, { lat: 0.01, lng: 0 })!).toBeCloseTo(-90, 0);
  });
  it('a straight road has no turn', () => {
    expect(turnAngleAt(straightPath, { lat: 0.01, lng: 0 })!).toBeCloseTo(0, 0);
  });
  it('no geometry, no angle', () => {
    expect(turnAngleAt(null, { lat: 0, lng: 0 })).toBeNull();
    expect(turnAngleAt([{ lat: 0, lng: 0 }, { lat: 0.01, lng: 0 }], { lat: 0, lng: 0 })).toBeNull();
  });
});

describe('nextTurn with the rider heading (the "it says left when I must turn right" bug)', () => {
  // North, then east. The maneuver at (0.01, 0) is a right turn.
  const path = [[0, 0], [0.01, 0], [0.01, 0.01]];
  const steps = () => [
    { lat: 0.01, lng: 0, instruction: 'Turn right', distance: 100, driveTime: 20, maneuverType: 'turn', modifier: 'right' },
  ];

  it('a rider heading towards the turn gets it, with the geometric angle', () => {
    const g = nextTurn(path, { lat: 0.005, lng: 0 }, steps(), 0)!;
    expect(g).not.toBeNull();
    expect(g.angleDeg!).toBeCloseTo(90, 0);
    expect(turnIconForAngle(g.angleDeg!)).toBe('aright');
  });

  it('a rider who already took the turn (now heading east) is not shown it again', () => {
    expect(nextTurn(path, { lat: 0.005, lng: 0 }, steps(), 90)).toBeNull();
  });

  it('a rider heading away from the route still gets the turn (the route has not changed)', () => {
    const g = nextTurn(path, { lat: 0.005, lng: 0 }, steps(), 270)!;
    expect(g).not.toBeNull();
    expect(g.angleDeg!).toBeCloseTo(90, 0);
  });

  it('without a heading the turn is still shown (the geometry decides the arrow)', () => {
    const g = nextTurn(path, { lat: 0.005, lng: 0 }, steps(), null)!;
    expect(g.angleDeg!).toBeCloseTo(90, 0);
  });

  it('does not skip the next turn based on an unreliable stationary heading', () => {
    const g = nextTurn(path, { lat: 0.005, lng: 0 }, steps(), navigationHeading(0, 90));
    expect(g?.step.instruction).toBe('Turn right');
    expect(navigationHeading(5, 90)).toBe(90);
  });
});


// ---------------------------------------------------------------------------
// Off-route detection: re-route when the rider LEAVES the road
// ---------------------------------------------------------------------------

describe('deviationFromPath', () => {
  // A due-east road along the equator: (0,0) → (0, 0.01).
  const path = [[0, 0], [0, 0.01]];

  it('is zero on the road and grows away from it', () => {
    expect(deviationFromPath(path, { lat: 0, lng: 0.005 })!).toBeLessThan(1);
    // ~1.1 km north of the road (0.01° latitude).
    expect(deviationFromPath(path, { lat: 0.01, lng: 0.005 })!).toBeGreaterThan(1000);
  });

  it('has nothing to say without a route or a position', () => {
    expect(deviationFromPath(null, { lat: 0, lng: 0 })).toBeNull();
    expect(deviationFromPath(path, null)).toBeNull();
    expect(deviationFromPath([[0, 0]], { lat: 0, lng: 0 })).toBeNull();
  });
});

describe('createOffRouteWatcher', () => {
  const path = [[0, 0], [0, 0.01]];
  const onRoad = { lat: 0, lng: 0.005 };
  const offRoad = { lat: 0.01, lng: 0.005 }; // ~1.1 km away

  it('says nothing while the rider is on the road', () => {
    const w = createOffRouteWatcher();
    expect(w.update(path, onRoad, 1000)).toBe(false);
    expect(w.update(path, onRoad, 9000)).toBe(false);
  });

  it('a short deviation (a wrong lane) is not a detour', () => {
    const w = createOffRouteWatcher();
    expect(w.update(path, offRoad, 1000)).toBe(false); // the streak starts
    expect(w.update(path, offRoad, 3000)).toBe(false); // still inside the hold window
  });

  it('a sustained deviation is a detour', () => {
    const w = createOffRouteWatcher();
    expect(w.update(path, offRoad, 1000)).toBe(false);
    expect(w.update(path, offRoad, 6000)).toBe(true); // 5 s later
    expect(w.update(path, offRoad, 7000)).toBe(true); // and it stays true
  });

  it('coming back onto the road clears the streak', () => {
    const w = createOffRouteWatcher();
    w.update(path, offRoad, 1000);
    expect(w.update(path, onRoad, 2000)).toBe(false);
    // A new deviation starts a new streak.
    expect(w.update(path, offRoad, 3000)).toBe(false);
  });

  it('without a route it never claims the rider is off it', () => {
    const w = createOffRouteWatcher();
    expect(w.update(null, offRoad, 1000)).toBe(false);
    expect(w.update(null, offRoad, 9000)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// The crash the ride test found: a maneuver at the END of the path has no
// outgoing segment, and reading it ran off the end of the array (the app died
// with "Cannot read property 'lat' of undefined" on the turn banner).
// ---------------------------------------------------------------------------

describe('a maneuver at the end of the path', () => {
  const path = [[0, 0], [0.01, 0], [0.01, 0.01]];

  it('never reads past the end of the path (the ride-test crash)', () => {
    // The last joint of the path (0.01, 0.01): no outgoing segment.
    expect(() => turnAngleAt(path.map(([lat, lng]) => ({ lat, lng })), { lat: 0.01, lng: 0.01 })).not.toThrow();
    expect(turnAngleAt(path.map(([lat, lng]) => ({ lat, lng })), { lat: 0.01, lng: 0.01 })).toBeNull();
  });

  it('the turn guide does not crash when the last step sits at the path end', () => {
    const steps = [
      { lat: 0.01, lng: 0.01, instruction: 'Arrive', distance: 10, driveTime: 5, maneuverType: 'arrive' },
    ];
    expect(() => nextTurn(path, { lat: 0.005, lng: 0 }, steps, 0)).not.toThrow();
    // The step is still ahead of the rider, so it is shown — but with no angle
    // (there is no outgoing segment), so the icon falls back to the provider text.
    const guide = nextTurn(path, { lat: 0.005, lng: 0 }, steps, 0)!;
    expect(guide.angleDeg).toBeNull();
  });
});
