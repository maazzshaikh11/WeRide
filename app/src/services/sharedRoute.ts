import firestore from '@react-native-firebase/firestore';
import { getLocationSocket } from './socketService';
import type { RouteResponse } from '../models/routeResponse';
import { P } from '../models/paths';
import { flattenPath } from '../utils/routeGeo';

/** The existing ride-plan rules permit only the ride creator to change its route. */
export async function publishSharedRoute(rideId: string, route: RouteResponse): Promise<void> {
  if (!getLocationSocket().connected) throw new Error('Connect to share the route with your crew');
  const points = route.path_points.map(([lat, lng]) => ({ lat, lng }));
  if (points.length < 2 || points.some((p) => !Number.isFinite(p.lat) || !Number.isFinite(p.lng))) throw new Error('This route has no valid road geometry');
  // Firestore forbids arrays of arrays. Keep the full geometry in chunks of
  // flat arrays inside maps; the short path remains compatible with older apps.
  const geometry_chunks: { path: number[] }[] = [];
  for (let i = 0; i < points.length; i += 200) {
    geometry_chunks.push({ path: points.slice(i, i + 200).flatMap((p) => [p.lat, p.lng]) });
  }
  await firestore().doc(P.ride(rideId)).update({
    'ride_plan.route': {
      route_id: route.route_id,
      selection_id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
      distance_km: route.distance_km,
      eta_minutes: route.eta_minutes,
      safety_score: route.safety_score,
      path: flattenPath(points, 200),
      geometry_chunks,
      turn_steps: route.turn_steps ?? [],
    },
  });
}
