import { publishSharedRoute } from '../src/services/sharedRoute';
import { routeStatsFromDoc } from '../src/services/rideService';

const mockUpdate = jest.fn();
let mockConnected = true;
jest.mock('@react-native-firebase/firestore', () => () => ({ doc: () => ({ update: mockUpdate }) }));
jest.mock('../src/services/socketService', () => ({ getLocationSocket: () => ({ connected: mockConnected }) }));

const route = { route_id: 'alternate', path_points: [[18.5, 73.8], [18.51, 73.81]], distance_km: 2,
  eta_minutes: 4, safety_score: 0.9, recalculated_at_hlc: '1:0' };

beforeEach(() => { mockConnected = true; mockUpdate.mockReset().mockResolvedValue(undefined); });

it('writes the selected route as a ride-plan update', async () => {
  await publishSharedRoute('ride', route);
  expect(mockUpdate).toHaveBeenCalledWith({ 'ride_plan.route': expect.objectContaining({
    route_id: 'alternate', path: [18.5, 73.8, 18.51, 73.81], distance_km: 2,
    selection_id: expect.any(String),
  }) });
});

it('does not queue a route selection while offline', async () => {
  mockConnected = false;
  await expect(publishSharedRoute('ride', route)).rejects.toThrow();
  expect(mockUpdate).not.toHaveBeenCalled();
});

it('reports a rejected write to the caller', async () => {
  mockUpdate.mockRejectedValue(new Error('permission denied'));
  await expect(publishSharedRoute('ride', route)).rejects.toThrow('permission denied');
});

it('reconstructs the full route instead of the compatibility overview', () => {
  const saved = routeStatsFromDoc({ distance_km: 2, eta_minutes: 4, safety_score: 0.9,
    path: [18.5, 73.8, 18.51, 73.81],
    geometry_chunks: [{ path: [18.5, 73.8, 18.505, 73.802] }, { path: [18.51, 73.81] }],
  });
  expect(saved?.path).toEqual([{ lat: 18.5, lng: 73.8 }, { lat: 18.505, lng: 73.802 }, { lat: 18.51, lng: 73.81 }]);
});
