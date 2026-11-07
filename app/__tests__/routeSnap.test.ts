/** Published positions are snapped to the active route (the crew sees the same dot). */
import { snapRadiusM, snapToRoute } from '../src/utils/routeSnap';

const ROUTE: Array<[number, number]> = [
  [18.52, 73.85],
  [18.53, 73.85], // 1.1 km north
];
const east = (m: number) => ({ lat: 18.525, lng: 73.85 + m / (111_320 * Math.cos((18.52 * Math.PI) / 180)) });

describe('routeSnap', () => {
  it('association radius is clamp(2.5 x accuracy, 10, 35)', () => {
    expect(snapRadiusM(5)).toBe(12.5);
    expect(snapRadiusM(1)).toBe(10);
    expect(snapRadiusM(100)).toBe(35);
    expect(snapRadiusM(null)).toBe(12.5);
  });

  it('snaps a fix beside the line onto it, keeping the along position', () => {
    const snapped = snapToRoute(ROUTE, east(6), 5)!;
    expect(snapped.offsetM).toBeCloseTo(6, 0);
    expect(snapped.lng).toBeCloseTo(73.85, 6);
    expect(snapped.lat).toBeCloseTo(18.525, 5);
  });

  it('refuses a fix outside the radius (a genuine departure stays visible)', () => {
    expect(snapToRoute(ROUTE, east(40), 5)).toBeNull();
    // …but a hopeless-accuracy fix has a wider, capped radius.
    expect(snapToRoute(ROUTE, east(30), 50)).not.toBeNull();
  });

  it('no route, bad input or a one-point path gives null', () => {
    expect(snapToRoute(null, east(1), 5)).toBeNull();
    expect(snapToRoute([[18.52, 73.85]], east(1), 5)).toBeNull();
    expect(snapToRoute(ROUTE, { lat: NaN, lng: 73.85 }, 5)).toBeNull();
  });
});
