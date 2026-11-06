/** M2.4: arrival + dead-reckoning hooks (G5 shape, G6/G7 building blocks). */
import { isArrived } from '../src/screens/map/nav/arrival';
import { deadReckon, gpsWeak } from '../src/screens/map/nav/deadReckon';
import { T } from '../src/screens/map/mapTuning';

const O = { lat: 18.52, lng: 73.85 };
const M_LAT = 1 / 111_320;
const north = (m: number) => ({ lat: O.lat + m * M_LAT, lng: O.lng });
const ROUTE = Array.from({ length: 7 }, (_, i) => [north(i * 1000).lat, north(i * 1000).lng] as [number, number]);

describe('nav hooks', () => {
  it('arrival needs both distance and speed', () => {
    expect(isArrived(north(10), north(0), 1, 20)).toBe(true);
    expect(isArrived(north(10), north(0), 8, 20)).toBe(false); // too fast
    expect(isArrived(north(40), north(0), 1, 5)).toBe(false); // too far (radius 25)
    expect(isArrived(north(40), north(0), 1, 45)).toBe(true); // wide fix widens the radius
    expect(isArrived(null, north(0), 1, 5)).toBe(false);
  });

  it('dead-reckons along the route while the fix is young', () => {
    const last = { pos: north(100), heading: 0, speedMps: 10, atMs: 0, alongM: 100 };
    const p = deadReckon(last, 2000, ROUTE)!;
    expect((p.lat - O.lat) * 111_320).toBeGreaterThan(115);
    expect((p.lat - O.lat) * 111_320).toBeLessThan(130);
    expect(p.lng).toBeCloseTo(O.lng, 6); // stays on the road
  });

  it('freezes after DEADRECKON_MAX_MS', () => {
    const last = { pos: north(0), heading: 0, speedMps: 10, atMs: 0, alongM: 0 };
    expect(deadReckon(last, T.DEADRECKON_MAX_MS + 1, ROUTE)).toBeNull();
  });

  it('falls back to the heading when off route, never beyond the cap', () => {
    const last = { pos: north(0), heading: 90, speedMps: 35, atMs: 0, alongM: -1 };
    const p = deadReckon(last, 3000, null)!;
    expect(p.lng).toBeGreaterThan(O.lng);
    expect(Math.abs((p.lng - O.lng) * 111_320 * Math.cos((O.lat * Math.PI) / 180))).toBeLessThanOrEqual(T.PRED_MAX_M * 4 + 1);
  });

  it('GPS weak after 3 s', () => {
    expect(gpsWeak(0, 2000)).toBe(false);
    expect(gpsWeak(0, 3500)).toBe(true);
  });
});
