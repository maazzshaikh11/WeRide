/**
 * Routing/geocoding provider abstraction + Ola Maps adapters.
 *
 * All tests are offline: global.fetch is mocked. No real Mapbox token, Ola key,
 * or ETA sidecar is required, and no live travel time is asserted — Pune
 * coordinates are only used to prove inputs are passed through unchanged.
 */
import { test, beforeEach, afterEach } from 'node:test';
import { strict as assert } from 'node:assert';

import { handleRoute, validateRouteResponse , __resetRouteCache } from '../astar.js';
import { decodePolyline, normalizeOlaDirections } from '../providers/ola_route_provider.js';
import { getRouteProvider, getGeocoder, routeProviderNames } from '../providers/index.js';

// --- fixtures --------------------------------------------------------------

// Pune: MG Road area -> Pune Airport area.
const ORIGIN = { lat: 18.5204, lng: 73.8567 };
const DEST = { lat: 18.5793, lng: 73.9089 };
const base = { group_id: 'g', origin: ORIGIN, destination: DEST, avoid_hazard_types: [] };

// Canonical Google polyline fixture (precision 5) -> [(38.5,-120.2),(40.7,-120.95),(43.252,-126.453)]
const GOOGLE_POLYLINE = '_p~iF~ps|U_ulLnnqC_mqNvxq`@';

const MAPBOX_ROUTE = {
  distance: 9000,
  duration: 900,
  geometry: { coordinates: [[73.8567, 18.5204], [73.88, 18.55], [73.9089, 18.5793]] },
  legs: [],
};

/** Ola Directions response using a GeoJSON LineString (lng,lat) geometry. */
function olaGeoResponse({ distanceM = 9000, durationS = 1080, trafficS = 1080 } = {}) {
  return {
    status: 'SUCCESS',
    routes: [
      {
        geometry: { type: 'LineString', coordinates: [[73.8567, 18.5204], [73.88, 18.55], [73.9089, 18.5793]] },
        legs: [
          {
            distance: { text: '9 km', value: distanceM },
            duration: { text: '15 mins', value: durationS },
            ...(trafficS != null ? { duration_in_traffic: { text: '18 mins', value: trafficS } } : {}),
            steps: [
              {
                start_location: { lat: 18.5204, lng: 73.8567 },
                maneuver: 'depart',
                html_instructions: 'Head <b>north</b> on <b>MG Road</b>',
                distance: { value: 100 },
                duration: { value: 60 },
                name: 'MG Road',
              },
              {
                start_location: { lat: 18.55, lng: 73.88 },
                maneuver: 'turn-right',
                html_instructions: 'Turn <b>right</b> onto <b>Airport Rd</b>',
                distance: { value: 800 },
                duration: { value: 120 },
                name: 'Airport Rd',
              },
            ],
          },
        ],
      },
    ],
  };
}

// --- harness ---------------------------------------------------------------

const jsonRes = (obj) => ({ ok: true, status: 200, json: async () => obj });

const saved = {
  fetch: global.fetch,
  mapbox: process.env.MAPBOX_ACCESS_TOKEN,
  ola: process.env.OLA_MAPS_API_KEY,
  provider: process.env.ROUTING_PROVIDER,
  ab: process.env.ROUTING_AB_TEST,
  priority: process.env.ETA_PRIORITY,
  sidecar: process.env.ETA_SIDECAR_URL,
  nodeEnv: process.env.NODE_ENV,
  allowDegraded: process.env.ALLOW_DEGRADED_ROUTE,
};

/**
 * Install a routing table-aware fetch mock. Records every call.
 * Route values: an object (JSON body), or one of 'error' | 'http500' | 'timeout' | 'badjson'.
 */
function installFetch(routes = {}) {
  const calls = [];
  const valueResponse = (v) => {
    if (v === 'error') throw new Error('network error');
    if (v === 'timeout') { const e = new Error('aborted'); e.name = 'AbortError'; throw e; }
    if (v === 'http500') return { ok: false, status: 500, json: async () => ({}) };
    if (v === 'badjson') return { ok: true, status: 200, json: async () => { throw new Error('bad json'); } };
    return jsonRes(v);
  };

  global.fetch = async (url, init = {}) => {
    const u = String(url);
    calls.push({ url: u, method: init.method || 'GET' });

    if (u.includes('api.mapbox.com/directions')) return valueResponse(routes.mapboxDirections ?? { routes: [] });
    if (u.includes('/routing/v1/directions')) return valueResponse(routes.olaDirections ?? { status: 'OK', routes: [] });
    if (u.includes('/places/v1/reverse-geocode')) return valueResponse(routes.olaReverse ?? { status: 'OK', results: [] });
    if (u.includes('/places/v1/geocode')) return valueResponse(routes.olaGeocode ?? { status: 'OK', results: [] });
    if (u.includes('api.mapbox.com/geocoding')) {
      const isReverse = /mapbox\.places\/-?\d+(\.\d+)?,-?\d+(\.\d+)?\.json/.test(u);
      return valueResponse(isReverse ? (routes.mapboxReverse ?? { features: [] }) : (routes.mapboxGeocode ?? { features: [] }));
    }
    throw new Error('sidecar down'); // ETA sidecar -> heuristic fallback
  };
  return calls;
}

function runRoute(body) {
  const res = {};
  res.json = (d) => { res.data = d; res.status_code = 200; return res; };
  res.status = (c) => ({ json: (d) => { res.data = d; res.status_code = c; return res; } });
  return handleRoute({ body }, res).then(() => res);
}

beforeEach(() => {
  __resetRouteCache();
  delete process.env.MAPBOX_ACCESS_TOKEN;
  delete process.env.OLA_MAPS_API_KEY;
  delete process.env.ROUTING_PROVIDER;
  delete process.env.ROUTING_AB_TEST;
  delete process.env.ETA_PRIORITY;
  delete process.env.NODE_ENV;
  delete process.env.ALLOW_DEGRADED_ROUTE;
  process.env.ETA_SIDECAR_URL = 'http://127.0.0.1:1'; // nothing listens -> heuristic
});

afterEach(() => {
  global.fetch = saved.fetch;
  const restore = (k, v) => { if (v === undefined) delete process.env[k]; else process.env[k] = v; };
  restore('MAPBOX_ACCESS_TOKEN', saved.mapbox);
  restore('OLA_MAPS_API_KEY', saved.ola);
  restore('ROUTING_PROVIDER', saved.provider);
  restore('ROUTING_AB_TEST', saved.ab);
  restore('ETA_PRIORITY', saved.priority);
  restore('ETA_SIDECAR_URL', saved.sidecar);
  restore('NODE_ENV', saved.nodeEnv);
  restore('ALLOW_DEGRADED_ROUTE', saved.allowDegraded);
});

// --- Ola normalisation (unit) ---------------------------------------------

test('decodePolyline decodes the canonical Google fixture', () => {
  const pts = decodePolyline(GOOGLE_POLYLINE);
  assert.equal(pts.length, 3);
  assert.ok(Math.abs(pts[0].lat - 38.5) < 1e-5 && Math.abs(pts[0].lng + 120.2) < 1e-5);
  assert.ok(Math.abs(pts[2].lat - 43.252) < 1e-5 && Math.abs(pts[2].lng + 126.453) < 1e-5);
});

test('normalizeOlaDirections: encoded polyline + {value} wrappers + HTML steps', () => {
  const data = {
    status: 'OK',
    routes: [
      {
        overview_polyline: { points: GOOGLE_POLYLINE },
        legs: [
          {
            distance: { value: 1234 },
            duration: { value: 600 },
            steps: [
              { start_location: { lat: 38.5, lng: -120.2 }, maneuver: 'depart', html_instructions: 'Head <b>north</b>', distance: { value: 100 }, duration: { value: 50 } },
              { start_location: { lat: 40.7, lng: -120.95 }, maneuver: 'turn-right', html_instructions: 'Turn <b>right</b>', distance: { value: 200 }, duration: { value: 80 } },
            ],
          },
        ],
      },
    ],
  };
  const [c] = normalizeOlaDirections(data);
  assert.equal(c.distanceM, 1234);
  assert.equal(c.durationS, 600);
  assert.equal(c.points.length, 3);
  assert.equal(c.steps.length, 2);
  assert.equal(c.steps[1].instruction, 'Turn right');
  assert.equal(c.steps[1].maneuver_type, 'turn');
  assert.equal(c.steps[1].modifier, 'right');
  assert.equal(c.turnCount, 1);
});

test('normalizeOlaDirections: non-OK status / null input yields no candidates', () => {
  assert.deepEqual(normalizeOlaDirections({ status: 'ZERO_RESULTS', routes: [] }), []);
  assert.deepEqual(normalizeOlaDirections(null), []);
  assert.deepEqual(normalizeOlaDirections({ status: 'OK', routes: [{ legs: [] }] }), []); // no geometry -> skipped
});

test('normalizeOlaDirections: accepts the real live shape (SUCCESS + encoded polyline + raw numbers + plain instructions)', () => {
  const data = {
    status: 'SUCCESS',
    routes: [
      {
        overview_polyline: GOOGLE_POLYLINE,
        legs: [
          {
            distance: 2901,
            duration: 427,
            steps: [
              { instructions: 'Head east on Ganeshkhind Road (SH60)', distance: 385, maneuver: 'depart', duration: 48, start_location: { lat: 38.5, lng: -120.2 } },
              { instructions: 'Turn left', distance: 120, maneuver: 'turn-left', duration: 15, start_location: { lat: 40.7, lng: -120.95 } },
            ],
          },
        ],
      },
    ],
  };
  const [c] = normalizeOlaDirections(data);
  assert.equal(c.distanceM, 2901);
  assert.equal(c.durationS, 427);
  assert.equal(c.points.length, 3);
  assert.equal(c.steps.length, 2);
  assert.equal(c.steps[0].instruction, 'Head east on Ganeshkhind Road (SH60)');
  assert.equal(c.steps[1].maneuver_type, 'turn');
  assert.equal(c.steps[1].modifier, 'left');
  assert.equal(c.turnCount, 1);
});

test('normalizeOlaDirections: prefers traffic-aware duration, never fabricates one', () => {
  const withTraffic = normalizeOlaDirections(olaGeoResponse({ durationS: 900, trafficS: 1080 }))[0];
  assert.equal(withTraffic.durationS, 1080);
  const noDuration = normalizeOlaDirections({
    status: 'OK',
    routes: [{ geometry: { coordinates: [[73.8, 18.5], [73.9, 18.6]] }, legs: [{ distance: { value: 5000 } }] }],
  })[0];
  assert.equal(noDuration.durationS, null);          // not invented
  assert.equal(noDuration.distanceM, 5000);
});

// --- provider selection ----------------------------------------------------

test('Mapbox remains the default provider', async () => {
  process.env.MAPBOX_ACCESS_TOKEN = 'pk.test';
  assert.equal(getRouteProvider().name, 'mapbox');
  const calls = installFetch({ mapboxDirections: { routes: [MAPBOX_ROUTE] } });
  const res = await runRoute(base);
  assert.equal(res.status_code, 200);
  assert.doesNotThrow(() => validateRouteResponse(res.data));
  assert.ok(calls.some((c) => c.url.includes('api.mapbox.com/directions')));
  assert.ok(!calls.some((c) => c.url.includes('/routing/v1/directions')));
  assert.equal(res.data.routing_ab, undefined);
});

test('Ola can be selected explicitly (ROUTING_PROVIDER=ola)', async () => {
  process.env.ROUTING_PROVIDER = 'ola';
  process.env.OLA_MAPS_API_KEY = 'ola.test';
  assert.equal(getRouteProvider().name, 'ola');
  const calls = installFetch({ olaDirections: olaGeoResponse() });
  const res = await runRoute(base);
  assert.equal(res.status_code, 200);
  assert.doesNotThrow(() => validateRouteResponse(res.data));
  const call = calls.find((c) => c.url.includes('/routing/v1/directions'));
  assert.ok(call, 'Ola Directions must be called');
  assert.equal(call.method, 'POST');
  assert.ok(!calls.some((c) => c.url.includes('api.mapbox.com')));
  // Geometry normalised to [lat, lng] contract order.
  assert.ok(Math.abs(res.data.path_points[0][0] - 18.5204) < 1e-6);
  assert.ok(Math.abs(res.data.path_points[0][1] - 73.8567) < 1e-6);
});

test('unknown ROUTING_PROVIDER falls back to mapbox', () => {
  process.env.ROUTING_PROVIDER = 'garbled';
  assert.equal(getRouteProvider().name, 'mapbox');
  assert.deepEqual(routeProviderNames().sort(), ['mapbox', 'ola']);
});

// --- A/B comparison --------------------------------------------------------

test('A/B sends both providers the same origin/destination and keeps primary = Mapbox', async () => {
  process.env.MAPBOX_ACCESS_TOKEN = 'pk.test';
  process.env.OLA_MAPS_API_KEY = 'ola.test';
  process.env.ROUTING_AB_TEST = 'true';
  const calls = installFetch({ mapboxDirections: { routes: [MAPBOX_ROUTE] }, olaDirections: olaGeoResponse() });
  const res = await runRoute(base);

  assert.equal(res.status_code, 200);
  const mb = calls.find((c) => c.url.includes('api.mapbox.com/directions'));
  const ola = calls.find((c) => c.url.includes('/routing/v1/directions'));
  assert.ok(mb && ola, 'both providers queried');

  // Same endpoints. Mapbox uses lng,lat; Ola uses lat,lng (URL-encoded comma).
  assert.ok(mb.url.includes('73.8567,18.5204'));
  assert.ok(decodeURIComponent(mb.url).includes(`73.9089,18.5793`));
  const olaDecoded = decodeURIComponent(ola.url);
  assert.ok(olaDecoded.includes('origin=18.5204,73.8567'));
  assert.ok(olaDecoded.includes('destination=18.5793,73.9089'));

  // Primary route is Mapbox's geometry, not Ola's.
  assert.ok(Math.abs(res.data.path_points[1][0] - 18.55) < 1e-9);

  const ab = res.data.routing_ab;
  assert.ok(ab, 'routing_ab present');
  assert.equal(ab.primary, 'mapbox');
  assert.equal(ab.providers.mapbox.ok, true);
  assert.equal(ab.providers.ola.ok, true);
  assert.equal(ab.providers.ola.provider, 'ola');
  assert.equal(ab.providers.ola.distance_km, 9);
  assert.equal(ab.providers.ola.duration_min, 18);   // traffic-aware, reported not applied
  assert.equal(ab.providers.ola.geometry_points, 3);
});

test('A/B is opt-in and cannot change the selected primary route', async () => {
  process.env.MAPBOX_ACCESS_TOKEN = 'pk.test';
  installFetch({ mapboxDirections: { routes: [MAPBOX_ROUTE] } });
  const withoutAb = await runRoute(base);

  process.env.ROUTING_AB_TEST = 'true'; // Ola key absent -> alternate reports unavailable
  installFetch({ mapboxDirections: { routes: [MAPBOX_ROUTE] } });
  const withAb = await runRoute(base);

  assert.equal(withoutAb.data.routing_ab, undefined);
  assert.deepEqual(withAb.data.path_points, withoutAb.data.path_points);
  assert.equal(withAb.data.distance_km, withoutAb.data.distance_km);
  assert.equal(withAb.data.eta_minutes, withoutAb.data.eta_minutes);
  assert.equal(withAb.data.eta_source, withoutAb.data.eta_source);
  assert.equal(withAb.data.routing_ab.providers.ola.ok, false);
  assert.equal(withAb.data.routing_ab.providers.ola.error, 'unavailable');
});

test('an alternate provider failing never breaks the primary result', async () => {
  process.env.MAPBOX_ACCESS_TOKEN = 'pk.test';
  process.env.OLA_MAPS_API_KEY = 'ola.test';
  process.env.ROUTING_AB_TEST = 'true';
  installFetch({ mapboxDirections: { routes: [MAPBOX_ROUTE] }, olaDirections: 'http500' });
  const res = await runRoute(base);
  assert.equal(res.status_code, 200);
  assert.ok(res.data.distance_km > 0);
  assert.equal(res.data.routing_ab.providers.ola.ok, false);
  assert.equal(res.data.routing_ab.providers.ola.error, 'request_failed');
  assert.equal(res.data.routing_ab.providers.mapbox.ok, true);
});

test('a provider timeout is reported, not thrown', async () => {
  process.env.MAPBOX_ACCESS_TOKEN = 'pk.test';
  process.env.OLA_MAPS_API_KEY = 'ola.test';
  process.env.ROUTING_AB_TEST = 'true';
  installFetch({ mapboxDirections: { routes: [MAPBOX_ROUTE] }, olaDirections: 'timeout' });
  const res = await runRoute(base);
  assert.equal(res.status_code, 200);
  assert.equal(res.data.routing_ab.providers.ola.error, 'timeout');
});

// --- failure / degradation -------------------------------------------------

test('Ola primary failure degrades to a straight line (still 200)', async () => {
  process.env.ROUTING_PROVIDER = 'ola';
  process.env.OLA_MAPS_API_KEY = 'ola.test';
  installFetch({ olaDirections: 'error' });
  const res = await runRoute(base);
  assert.equal(res.status_code, 200);
  assert.doesNotThrow(() => validateRouteResponse(res.data));
  assert.deepEqual(res.data.path_points, [[ORIGIN.lat, ORIGIN.lng], [DEST.lat, DEST.lng]]);
});

test('malformed / empty Ola responses degrade instead of erroring', async () => {
  process.env.ROUTING_PROVIDER = 'ola';
  process.env.OLA_MAPS_API_KEY = 'ola.test';
  for (const olaDirections of [{ status: 'OK' }, 'badjson']) {
    installFetch({ olaDirections });
    const res = await runRoute(base);
    assert.equal(res.status_code, 200);
    assert.doesNotThrow(() => validateRouteResponse(res.data));
    assert.deepEqual(res.data.path_points, [[ORIGIN.lat, ORIGIN.lng], [DEST.lat, DEST.lng]]);
  }
});

test('Ola selected without a key: unavailable, degraded, no request made', async () => {
  process.env.ROUTING_PROVIDER = 'ola';
  assert.equal(getRouteProvider('ola').available(), false);
  const calls = installFetch({});
  const res = await runRoute(base);
  assert.equal(res.status_code, 200);
  assert.equal(res.data.path_points.length, 2);
  assert.ok(!calls.some((c) => c.url.includes('/routing/v1/directions')));
});

test('refuses to serve a straight-line route in production (and honours ALLOW_DEGRADED_ROUTE)', async () => {
  // No provider credential in any case -> the degraded branch.
  const straightLine = [[ORIGIN.lat, ORIGIN.lng], [DEST.lat, DEST.lng]];
  installFetch({});

  process.env.NODE_ENV = 'production';
  delete process.env.ALLOW_DEGRADED_ROUTE;
  __resetRouteCache();
  const refused = await runRoute(base);
  assert.equal(refused.status_code, 503);
  assert.deepEqual(refused.data, { error: 'routing provider unavailable' });

  process.env.ALLOW_DEGRADED_ROUTE = '1'; // explicit opt-out keeps today's behavior
  __resetRouteCache();
  const optedOut = await runRoute(base);
  assert.equal(optedOut.status_code, 200);
  assert.doesNotThrow(() => validateRouteResponse(optedOut.data));
  assert.deepEqual(optedOut.data.path_points, straightLine);

  process.env.NODE_ENV = 'development';
  delete process.env.ALLOW_DEGRADED_ROUTE;
  __resetRouteCache();
  const dev = await runRoute(base);
  assert.equal(dev.status_code, 200);
  assert.deepEqual(dev.data.path_points, straightLine);
});

// --- ETA-model separation --------------------------------------------------

test('ETA_PRIORITY=mapbox uses the selected provider road duration; model stays distinct', async () => {
  process.env.ROUTING_PROVIDER = 'ola';
  process.env.OLA_MAPS_API_KEY = 'ola.test';
  process.env.ETA_PRIORITY = 'mapbox';
  installFetch({ olaDirections: olaGeoResponse({ durationS: 900, trafficS: 1200 }) }); // 20 min
  const res = await runRoute(base);
  assert.equal(res.data.eta_source, 'mapbox');
  assert.equal(res.data.eta_minutes, 20);
  assert.equal(res.data.road_duration_min, 20);
  assert.equal(res.data.ml_eta_minutes, undefined); // sidecar unreachable
});

// --- geocoders -------------------------------------------------------------

test('Ola geocoder normalises forward + reverse results', async () => {
  process.env.OLA_MAPS_API_KEY = 'ola.test';
  const calls = installFetch({
    // Live forward shape: "geocodingResults", coords under geometry.location.
    olaGeocode: { geocodingResults: [{ formatted_address: 'Phoenix Marketcity, Pune', geometry: { location: { lat: 18.5614, lng: 73.7764 } } }] },
    olaReverse: { results: [{ formatted_address: 'Koregaon Park, Pune' }] },
  });
  const g = getGeocoder('ola');
  assert.equal(g.available(), true);
  assert.deepEqual(await g.forward('Phoenix Marketcity Pune', { limit: 3 }), [
    { label: 'Phoenix Marketcity, Pune', lat: 18.5614, lng: 73.7764 },
  ]);
  assert.equal(await g.reverse(18.5362, 73.8933), 'Koregaon Park, Pune');
  assert.ok(calls.some((c) => c.url.includes('/places/v1/geocode')));
  assert.ok(calls.some((c) => c.url.includes('/places/v1/reverse-geocode')));
});

test('Ola geocoder without a key is unavailable and returns nothing (no fabrication)', async () => {
  const g = getGeocoder('ola');
  assert.equal(g.available(), false);
  assert.deepEqual(await g.forward('anywhere at all'), []);
  assert.equal(await g.reverse(18.5, 73.8), null);
});

test('Mapbox geocoder normalises forward + reverse results', async () => {
  process.env.MAPBOX_ACCESS_TOKEN = 'pk.test';
  installFetch({
    mapboxGeocode: { features: [{ place_name: 'Pune, Maharashtra, India', center: [73.8567, 18.5204] }] },
    mapboxReverse: { features: [{ text: 'Koregaon Park' }] },
  });
  const g = getGeocoder('mapbox');
  assert.deepEqual(await g.forward('Pune'), [{ label: 'Pune, Maharashtra, India', lat: 18.5204, lng: 73.8567 }]);
  assert.equal(await g.reverse(18.5362, 73.8933), 'Koregaon Park');
});

test('Mapbox geocoder without a token is unavailable', async () => {
  const g = getGeocoder('mapbox');
  assert.equal(g.available(), false);
  assert.deepEqual(await g.forward('Pune'), []);
  assert.equal(await g.reverse(18.5, 73.8), null);
});
