import { NavStateAdapter } from '../src/screens/map/nav/navState';
import { distanceToPathM } from '../src/utils/routeGeo';
import { verifiedLocationFromJson } from '../src/models/verifiedLocation';

const route: Array<[number, number]> = [[18.52, 73.85], [18.5202, 73.85], [18.5202, 73.8502]];
const path = route.map(([lat, lng]) => ({ lat, lng }));
const fix = (lat: number, lng: number, time: number, heading: number) => verifiedLocationFromJson({
  rider_id: 'me', group_id: 'g', timestamp_hlc: `${time}:0`, lat, lng,
  speed_mps: 1, heading_deg: heading, spoof_flag: false, nis_score: 0, accuracy_m: 5,
});

test('own marker and camera stay on the route through a bend', () => {
  const nav = new NavStateAdapter();
  nav.update(fix(18.5201, 73.85, 1, 0), route, 1000);
  const next = nav.update(fix(18.5202, 73.8501, 2, 90), route, 2000)!;
  expect(next.onRoute).toBe(true);
  for (const state of [next, nav.update(null, route, 2500)!]) {
    expect(distanceToPathM(state, path)).toBeLessThan(0.05);
    expect(distanceToPathM(state.target, path)).toBeLessThan(0.05);
  }
});

test('a genuinely off-route fix is not forced onto the route', () => {
  const nav = new NavStateAdapter();
  const state = nav.update(fix(18.522, 73.852, 1, 0), route, 1000)!;
  expect(state.onRoute).toBe(false);
  expect(distanceToPathM(state, path)).toBeGreaterThan(100);
});
