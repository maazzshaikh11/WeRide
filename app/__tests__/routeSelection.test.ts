import { selectAlternative, drawableAlternates } from '../src/utils/routeOptions';
import type { RouteResponse } from '../src/models/routeResponse';

test('selecting a route changes navigation data and keeps the former route selectable', () => {
  const route: RouteResponse = { route_id: 'a', path_points: [[19, 72], [20, 73]], distance_km: 10, eta_minutes: 20, safety_score: 0.9, recalculated_at_hlc: '1:0', turn_steps: [{ lat: 19, lng: 72, instruction: 'Old', distance: 1, driveTime: 1, maneuverType: 'turn' }], alternatives: [{ route_id: 'b', path_points: [[19, 72], [20, 74]], distance_km: 12, eta_minutes: 25, safety_score: 0.8, hazard_count: 0, label: 'Alternative' }] };
  const next = selectAlternative(route, 'b');
  expect(next.route_id).toBe('b');
  expect(next.path_points).toEqual(route.alternatives![0].path_points);
  expect(next.eta_minutes).toBe(25);
  expect(next.turn_steps).toBeUndefined();
  expect(drawableAlternates(next).map((a) => a.route_id)).toEqual(['a']);
  expect(selectAlternative(next, 'a').path_points).toEqual(route.path_points);
  expect(selectAlternative(next, 'unknown')).toBe(next);
});
