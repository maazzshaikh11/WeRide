/**
 * Mapbox RouteProvider adapter — the existing default.
 *
 * A thin wrapper over mapbox_directions.js so the routing core depends on the
 * provider interface, not on Mapbox directly. Behaviour is intentionally
 * unchanged: it returns the same candidate shape astar.js already consumes
 * ({ distanceM, durationS, points, turnCount, steps }).
 *
 * @typedef {import('./index.js').RouteProvider} RouteProvider
 */
import { fetchMapboxRoutes, getMapboxToken } from '../mapbox_directions.js';

/** @returns {RouteProvider} */
export function createMapboxRouteProvider() {
  return {
    name: 'mapbox',
    available: () => Boolean(getMapboxToken()),
    routes: (origin, destination) => fetchMapboxRoutes(origin, destination),
  };
}
