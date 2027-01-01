/** B3 — off-screen chips: inside/outside, bearing, edge placement, cap. */
import { regionBounds, offScreenChips } from '../src/screens/map/live/liveGeometry';

const view = { width: 400, height: 800, west: 73.84, south: 18.51, east: 73.86, north: 18.53 };
const own = { lat: 18.52, lng: 73.85 };
const rider = (id: string, lat: number, lng: number) => ({ riderId: id, location: { lat, lng } });

describe('offScreenChips', () => {
  it('no chip for a rider inside the bounds', () => {
    expect(offScreenChips(own, [rider('a', 18.5201, 73.8501)], view)).toEqual([]);
  });

  it('a rider east of the view gets a chip on the right edge, bearing east', () => {
    const [c] = offScreenChips(own, [rider('b', 18.52, 73.87)], view);
    expect(c.riderId).toBe('b');
    expect(c.bearingDeg).toBeCloseTo(90, 0);
    expect(c.edgeX).toBeGreaterThan(0.9);
    expect(c.edgeY).toBeCloseTo(0.5, 1);
    expect(c.distanceM).toBeGreaterThan(1000);
  });

  it('sorts nearest first and caps the list', () => {
    const many = Array.from({ length: 9 }, (_, i) => rider(`r${i}`, 18.52, 73.87 + i * 0.01));
    const chips = offScreenChips(own, many, view);
    expect(chips).toHaveLength(6);
    expect(chips[0].riderId).toBe('r0');
    expect(chips[0].distanceM).toBeLessThan(chips[1].distanceM);
  });

  it('nothing without an own position', () => {
    expect(offScreenChips(null, [rider('c', 18.9, 73.9)], view)).toEqual([]);
  });
});

it('reads MapLibre corners in either order and rejects incomplete viewports', () => {
  const expected = { west: 72, south: 18, east: 73, north: 19 };
  expect(regionBounds([[73, 19], [72, 18]])).toEqual(expected);
  expect(regionBounds([[72, 18], [73, 19]])).toEqual(expected);
  expect(regionBounds([[73, 19], [NaN, 18]])).toBeNull();
  expect(regionBounds(undefined)).toBeNull();
});
