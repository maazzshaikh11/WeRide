/**
 * Ola Maps RouteProvider adapter (Directions API v1).
 *
 * Endpoint (verified live against api.olamaps.io with a working key):
 *   POST https://api.olamaps.io/routing/v1/directions
 *   query: api_key, origin=lat,lng, destination=lat,lng, alternatives, steps,
 *          overview, traffic_metadata, language
 *
 * Verified (2026-10-10) live response shape:
 *   status: "SUCCESS"  (NOT GeoJSON; NOT "OK")
 *   routes[0].overview_polyline: ENCODED POLYLINE STRING
 *   routes[0].legs[i].distance / duration: RAW NUMBERS (not {value} wrappers)
 *   legs[].steps[].instructions: PLAIN TEXT (not html_instructions)
 *   legs[].duration_in_traffic: NOT returned by traffic_metadata=true here
 *     (travel_advisory congestion segments only) — so duration is ordinary.
 *
 * Everything is normalised defensively into the same candidate shape astar.js
 * consumes: { distanceM, durationS, points:[{lat,lng}], turnCount, steps }.
 *
 * Nothing is fabricated: a missing distance is measured from the real returned
 * geometry; a missing duration stays null (the caller then reports no road
 * duration rather than inventing one). See docs/ROUTING_PROVIDERS.md.
 *
 * @typedef {import('./index.js').RouteProvider} RouteProvider
 * @typedef {import('./index.js').LatLng} LatLng
 */
import { haversineMeters } from '../geo.js';
import { fetchJson, DEFAULT_TIMEOUT_MS } from './http.js';
import { getOlaApiKey, getOlaBaseUrl } from './config.js';

/**
 * Decode a Google-encoded polyline (precision 5 by default, which is what Ola
 * uses for `overview_polyline`).
 * @param {string} encoded
 * @param {number} [precision]
 * @returns {LatLng[]}
 */
export function decodePolyline(encoded, precision = 5) {
  if (typeof encoded !== 'string' || encoded.length === 0) return [];
  const factor = Math.pow(10, precision);
  const out = [];
  let index = 0;
  let lat = 0;
  let lng = 0;
  while (index < encoded.length) {
    let b;
    let shift = 0;
    let result = 0;
    do {
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    lat += (result & 1) !== 0 ? ~(result >> 1) : result >> 1;

    shift = 0;
    result = 0;
    do {
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    lng += (result & 1) !== 0 ? ~(result >> 1) : result >> 1;

    out.push({ lat: lat / factor, lng: lng / factor });
  }
  return out;
}

/** Read a scalar that may be a raw number or Ola's `{ text, value }` wrapper. */
function num(v) {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (v && typeof v === 'object' && typeof v.value === 'number' && Number.isFinite(v.value)) {
    return v.value;
  }
  return null;
}

/** Ola instructions are HTML (`Head <b>east</b> on <b>Main Rd</b>`). */
function stripHtml(s) {
  return typeof s === 'string' ? s.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim() : '';
}

/** Map an Ola maneuver string ("turn-right") onto { type, modifier }. */
function parseManeuver(m) {
  const s = typeof m === 'string' ? m.toLowerCase() : '';
  if (!s) return { type: 'unknown', modifier: '' };
  const parts = s.split('-');
  if (s.includes('roundabout') || s.includes('rotary')) {
    return { type: 'roundabout', modifier: parts.slice(1).join('-') };
  }
  if (parts[0] === 'turn') return { type: 'turn', modifier: parts.slice(1).join('-') };
  if (parts[0] === 'keep') return { type: 'keep', modifier: parts.slice(1).join('-') };
  return { type: parts[0], modifier: parts.slice(1).join('-') };
}

/** Extract route geometry, tolerating every shape Ola might return. */
function pointsFromRoute(route) {
  if (!route || typeof route !== 'object') return [];

  // 1. Encoded overview polyline (the documented field, string or { points }).
  const ov = route.overview_polyline ?? route.overviewPolyline;
  if (typeof ov === 'string' && ov) return decodePolyline(ov);
  if (ov && typeof ov.points === 'string' && ov.points) return decodePolyline(ov.points);

  // 2. Some responses carry GeoJSON-ish geometry instead.
  const g = route.geometry;
  if (typeof g === 'string' && g) return decodePolyline(g);
  if (g && Array.isArray(g.coordinates)) {
    return g.coordinates.map(([lng, lat]) => ({ lat, lng }));
  }
  if (Array.isArray(g)) {
    return g.map((p) => (Array.isArray(p) ? { lat: p[1], lng: p[0] } : { lat: p.lat, lng: p.lng }));
  }

  // 3. Last resort: stitch step start points (still real data, not invented).
  const pts = [];
  for (const leg of route.legs || []) {
    for (const step of leg.steps || []) {
      const loc = step.start_location || step.startLocation;
      if (loc && Number.isFinite(loc.lat) && Number.isFinite(loc.lng)) {
        pts.push({ lat: loc.lat, lng: loc.lng });
      }
    }
  }
  return pts.length >= 2 ? pts : [];
}

/** Distance (m) and duration (s), preferring traffic-aware duration. */
function routeTotals(route) {
  const legs = Array.isArray(route.legs) ? route.legs : [];
  let legDistance = 0;
  let haveLegDistance = false;
  let legDuration = 0;
  let haveLegDuration = false;
  for (const leg of legs) {
    const d = num(leg.distance);
    if (d != null) {
      legDistance += d;
      haveLegDistance = true;
    }
    const t = num(leg.duration_in_traffic) ?? num(leg.duration);
    if (t != null) {
      legDuration += t;
      haveLegDuration = true;
    }
  }

  let distanceM = num(route.distance);
  if (distanceM == null && haveLegDistance) distanceM = legDistance;

  let durationS = haveLegDuration ? legDuration : null;
  if (durationS == null) durationS = num(route.duration_in_traffic) ?? num(route.duration);

  return { distanceM, durationS };
}

/** Normalise Ola legs/steps into the internal turn-step shape. */
function stepsFromRoute(route) {
  const steps = [];
  for (const leg of route.legs || []) {
    for (const step of leg.steps || []) {
      const loc = step.start_location || step.startLocation || step.location;
      if (!loc || !Number.isFinite(loc.lat) || !Number.isFinite(loc.lng)) continue;
      const { type, modifier } = parseManeuver(step.maneuver);
      steps.push({
        lat: loc.lat,
        lng: loc.lng,
        instruction: stripHtml(step.html_instructions ?? step.instructions ?? step.instruction),
        distance: Math.round(num(step.distance) ?? 0),
        drive_time: Math.round(num(step.duration) ?? 0),
        maneuver_type: type || 'unknown',
        modifier: modifier || '',
        name: typeof step.name === 'string' ? step.name : '',
      });
    }
  }
  return steps;
}

function countTurns(steps) {
  return steps.filter((s) => s.maneuver_type === 'turn' || s.maneuver_type === 'roundabout').length;
}

/** Measure the decoded geometry so a missing Ola distance is not fabricated. */
function polylineLengthMeters(points) {
  let total = 0;
  for (let i = 1; i < points.length; i += 1) {
    total += haversineMeters(points[i - 1].lat, points[i - 1].lng, points[i].lat, points[i].lng);
  }
  return total;
}

/**
 * Normalise a raw Ola Directions response into route candidates.
 * Exported for unit testing.
 * @param {any} data
 * @returns {Array<{distanceM:number, durationS:number|null, points:LatLng[], turnCount:number, steps:any[]}>}
 */
export function normalizeOlaDirections(data) {
  if (!data || typeof data !== 'object') return [];
  const status = typeof data.status === 'string' ? data.status.toUpperCase() : '';
  // Live API uses "SUCCESS"; the community docs show "OK". Accept both.
  if (status && status !== 'OK' && status !== 'SUCCESS') return [];

  const routes = Array.isArray(data.routes) ? data.routes : [];
  const out = [];
  for (const route of routes) {
    if (!route || typeof route !== 'object') continue;
    const points = pointsFromRoute(route);
    if (points.length < 2) continue;
    const steps = stepsFromRoute(route);
    const { distanceM, durationS } = routeTotals(route);
    const distance = distanceM != null && distanceM > 0 ? distanceM : polylineLengthMeters(points);
    out.push({
      distanceM: distance,
      durationS: durationS != null && durationS > 0 ? durationS : null,
      points,
      turnCount: countTurns(steps),
      steps,
    });
  }
  return out;
}

/** @returns {RouteProvider} */
export function createOlaRouteProvider() {
  return {
    name: 'ola',
    available: () => Boolean(getOlaApiKey()),
    /**
     * Returns null when unconfigured so the caller degrades exactly as it does
     * for a missing Mapbox token. Throws on network/HTTP/parse errors.
     */
    routes: async (origin, destination) => {
      const key = getOlaApiKey();
      if (!key) return null;

      const params = new URLSearchParams({
        api_key: key,
        origin: `${origin.lat},${origin.lng}`,
        destination: `${destination.lat},${destination.lng}`,
        alternatives: 'true',
        steps: 'true',
        overview: 'full',
        traffic_metadata: 'true',
        language: 'en',
      });
      // Ola's Directions API is a POST with the parameters in the query string.
      const url = `${getOlaBaseUrl()}/routing/v1/directions?${params.toString()}`;
      const headers = { Accept: 'application/json' };
      const data = await fetchJson(url, { method: 'POST', headers, timeoutMs: DEFAULT_TIMEOUT_MS });
      return normalizeOlaDirections(data);
    },
  };
}
