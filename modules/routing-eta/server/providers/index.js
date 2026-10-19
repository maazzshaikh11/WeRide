/**
 * Provider registry for routing and geocoding.
 *
 * Two small interfaces keep the routing core independent of any single vendor:
 *
 *   RouteProvider:  { name, available(), routes(origin, dest) -> Candidate[]|null }
 *   Geocoder:       { name, available(), forward(query, opts) -> GeoResult[],
 *                     reverse(lat, lng) -> string|null }
 *
 * `routes()` returns null when the provider is unconfigured (so the caller
 * degrades exactly as before) and throws on transport/parse errors. Mapbox is
 * the default; nothing here touches the React Native renderer or offline maps.
 *
 * @typedef {{lat:number, lng:number}} LatLng
 * @typedef {{lat:number,lng:number,instruction:string,distance:number,drive_time:number,maneuver_type:string,modifier:string,name:string}} TurnStep
 * @typedef {{distanceM:number, durationS:number|null, points:LatLng[], turnCount:number, steps:TurnStep[]}} RouteCandidate
 * @typedef {{label:string, lat:number, lng:number}} GeoResult
 * @typedef {{name:string, available:()=>boolean, routes:(origin:LatLng, destination:LatLng)=>Promise<RouteCandidate[]|null>}} RouteProvider
 * @typedef {{name:string, available:()=>boolean, forward:(query:string, opts?:{proximity?:LatLng, limit?:number})=>Promise<GeoResult[]>, reverse:(lat:number, lng:number)=>Promise<string|null>}} Geocoder
 */
import { getRouteProviderName, isAbTestEnabled } from './config.js';
import { createMapboxRouteProvider } from './mapbox_route_provider.js';
import { createOlaRouteProvider } from './ola_route_provider.js';
import { createMapboxGeocoder } from './mapbox_geocoder.js';
import { createOlaGeocoder } from './ola_geocoder.js';

// Re-export the env accessors so callers can depend on the registry alone.
export { getRouteProviderName, isAbTestEnabled, getOlaApiKey, getOlaBaseUrl } from './config.js';

const ROUTE_PROVIDER_FACTORIES = {
  mapbox: createMapboxRouteProvider,
  ola: createOlaRouteProvider,
};

const GEOCODER_FACTORIES = {
  mapbox: createMapboxGeocoder,
  ola: createOlaGeocoder,
};

/** All known provider names. */
export function routeProviderNames() {
  return Object.keys(ROUTE_PROVIDER_FACTORIES);
}

/** @returns {RouteProvider} */
export function getRouteProvider(name = getRouteProviderName()) {
  const factory = ROUTE_PROVIDER_FACTORIES[name] || ROUTE_PROVIDER_FACTORIES.mapbox;
  return factory();
}

/** @returns {Geocoder} */
export function getGeocoder(name = getRouteProviderName()) {
  const factory = GEOCODER_FACTORIES[name] || GEOCODER_FACTORIES.mapbox;
  return factory();
}

const round2 = (n) => Math.round(n * 100) / 100;

/** Compact, JSON-safe summary of one provider's top candidate. */
function summarize(name, candidates, error) {
  if (error) return { provider: name, ok: false, error };
  if (!Array.isArray(candidates) || candidates.length === 0) {
    return { provider: name, ok: false, error: candidates === null ? 'unavailable' : 'no_routes' };
  }
  const best = candidates[0];
  return {
    provider: name,
    ok: true,
    distance_km: round2(best.distanceM / 1000),
    duration_min: best.durationS != null && Number.isFinite(best.durationS) ? round2(best.durationS / 60) : null,
    geometry_points: best.points.length,
    turn_count: best.turnCount,
    alternatives: candidates.length,
  };
}

/**
 * Opt-in diagnostics for the SAME origin/destination: every provider's own
 * distance/duration/success/geometry. It NEVER affects which route is returned
 * (the primary candidates are passed in, not re-derived) and never throws —
 * a failing provider is reported as ok:false. Durations are reported side by
 * side, never averaged.
 *
 * @param {string} primaryName
 * @param {RouteCandidate[]|null} primaryCandidates already-fetched primary result
 * @param {LatLng} origin
 * @param {LatLng} destination
 */
export async function routeComparisonDiagnostics(primaryName, primaryCandidates, origin, destination) {
  const providers = {};
  for (const name of routeProviderNames()) {
    if (name === primaryName) {
      providers[name] = summarize(name, primaryCandidates, null);
      continue;
    }
    try {
      const candidates = await getRouteProvider(name).routes(origin, destination);
      providers[name] = summarize(name, candidates, null);
    } catch (e) {
      providers[name] = summarize(name, null, e && e.name === 'AbortError' ? 'timeout' : 'request_failed');
    }
  }
  return { enabled: true, primary: primaryName, providers };
}

/**
 * One-time (non-fatal) boot log: warns when the configured provider — or an
 * A/B participant — has no credentials.
 */
export function logRoutingConfig(logger = console) {
  const primary = getRouteProvider(getRouteProviderName());
  if (!primary.available()) {
    logger.warn(
      `[routing] provider '${primary.name}' has no credentials; routes will degrade to straight lines.`
    );
  }
  if (isAbTestEnabled()) {
    for (const name of routeProviderNames()) {
      if (!getRouteProvider(name).available()) {
        logger.warn(`[routing] ROUTING_AB_TEST=true but provider '${name}' has no credentials.`);
      }
    }
  }
}
