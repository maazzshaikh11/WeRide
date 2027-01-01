/**
 * ETA sidecar integration tests.
 *
 * Unlike eta_model.test.js (which mocks global.fetch), these tests stand up a
 * REAL local HTTP server that speaks the sidecar's `/predict` contract, so a
 * request actually leaves the Node process and a response is parsed/validated.
 * No Python/LightGBM or Mapbox token is required.
 */
import { test, beforeEach, afterEach } from 'node:test';
import { strict as assert } from 'node:assert';
import http from 'node:http';
import { predictEta, predictEtaWithSource } from '../eta_model.js';
import { handleRoute , __resetRouteCache } from '../astar.js';

const realFetch = global.fetch;
const realSidecarUrl = process.env.ETA_SIDECAR_URL;
const realToken = process.env.MAPBOX_ACCESS_TOKEN;
const realPriority = process.env.ETA_PRIORITY;

/** Start a fake sidecar that replies according to `reply(reqBody) -> {status, body}`. */
function startFakeSidecar(reply) {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      let body = '';
      req.on('data', (c) => { body += c; });
      req.on('end', () => {
        let parsed = null;
        try { parsed = JSON.parse(body); } catch { /* ignore */ }
        const { status, body: out } = reply(req, parsed);
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(out));
      });
    });
    server.listen(0, '127.0.0.1', () => {
      resolve({ server, url: `http://127.0.0.1:${server.address().port}` });
    });
  });
}

afterEach(() => {
  global.fetch = realFetch;
  if (realSidecarUrl === undefined) delete process.env.ETA_SIDECAR_URL;
  else process.env.ETA_SIDECAR_URL = realSidecarUrl;
  if (realToken === undefined) delete process.env.MAPBOX_ACCESS_TOKEN;
  else process.env.MAPBOX_ACCESS_TOKEN = realToken;
  if (realPriority === undefined) delete process.env.ETA_PRIORITY;
  else process.env.ETA_PRIORITY = realPriority;
});

// ---------------------------------------------------------------------------
// predictEtaWithSource: genuine model round-trip
// ---------------------------------------------------------------------------

beforeEach(() => { __resetRouteCache(); });
test('reaches a live sidecar and reports source=model with the returned ETA', async () => {
  const { server, url } = await startFakeSidecar(() => ({ status: 200, body: { eta: 42 } }));
  process.env.ETA_SIDECAR_URL = url;
  try {
    const result = await predictEtaWithSource([10, 0, 14, 1, 0, 40]);
    assert.equal(result.source, 'model');
    assert.equal(result.eta, 42);
    // The backwards-compatible wrapper returns the number.
    assert.equal(await predictEta([10, 0, 14, 1, 0, 40]), 42);
  } finally {
    server.close();
  }
});

test('passes the six features to the sidecar (echoed as 3×distance)', async () => {
  let seen = null;
  const { server, url } = await startFakeSidecar((req, body) => {
    seen = body;
    return { status: 200, body: { eta: body.distance_km * 3 } };
  });
  process.env.ETA_SIDECAR_URL = url;
  try {
    const result = await predictEtaWithSource([10, 2, 14, 1, 0, 40]);
    assert.equal(result.source, 'model');
    assert.equal(result.eta, 30);
    assert.deepEqual(seen, {
      distance_km: 10, turn_count: 2, hour_of_day: 14, day_of_week: 1, hazard_count: 0, avg_speed_limit: 40,
    });
  } finally {
    server.close();
  }
});

test('long-distance routes skip the short-trip model even when it returns 48 minutes', async () => {
  let calls = 0;
  const { server, url } = await startFakeSidecar(() => { calls++; return { status: 200, body: { eta: 48 } }; });
  process.env.ETA_SIDECAR_URL = url;
  try {
    const result = await predictEtaWithSource([2258.99, 0, 14, 1, 0, 40]);
    assert.equal(result.source, 'heuristic');
    assert.ok(result.eta > 3000);
    assert.equal(calls, 0);
  } finally { server.close(); }
});

test('malformed / non-finite / out-of-range / non-200 responses fall back (heuristic)', async () => {
  const cases = [
    { name: 'string eta', reply: () => ({ status: 200, body: { eta: 'nope' } }) },
    { name: 'null eta', reply: () => ({ status: 200, body: { eta: null } }) },
    { name: 'NaN eta', reply: () => ({ status: 200, body: { eta: NaN } }) },
    { name: 'out of range', reply: () => ({ status: 200, body: { eta: 999 } }) },
    { name: 'http 500', reply: () => ({ status: 500, body: { error: 'boom' } }) },
  ];
  for (const c of cases) {
    const { server, url } = await startFakeSidecar(c.reply);
    process.env.ETA_SIDECAR_URL = url;
    try {
      const result = await predictEtaWithSource([10, 0, 14, 1, 0, 40]);
      assert.equal(result.source, 'heuristic', `${c.name} should fall back`);
      assert.ok(result.eta > 0, `${c.name} fallback ETA positive`);
    } finally {
      server.close();
    }
  }
});

test('connection refused falls back (heuristic) rather than throwing', async () => {
  process.env.ETA_SIDECAR_URL = 'http://127.0.0.1:1'; // nothing listens here
  const result = await predictEtaWithSource([10, 0, 14, 1, 0, 40]);
  assert.equal(result.source, 'heuristic');
  assert.ok(result.eta > 0);
});

// ---------------------------------------------------------------------------
// handleRoute: Mapbox duration vs model vs heuristic provenance
// ---------------------------------------------------------------------------

function runRoute(body) {
  const res = {};
  res.json = (d) => { res.data = d; res.status_code = 200; return res; };
  res.status = (c) => ({ json: (d) => { res.data = d; res.status_code = c; return res; } });
  return handleRoute({ body }, res).then(() => res);
}

/** Mock Mapbox Directions; forward every other URL to the real sidecar server. */
function mockMapbox(routes) {
  global.fetch = async (url, init) => {
    const u = String(url);
    if (u.includes('api.mapbox.com/directions')) {
      return { ok: true, status: 200, json: async () => ({ routes }) };
    }
    return realFetch(url, init); // -> local sidecar
  };
}

const base = {
  group_id: 'g',
  origin: { lat: 19.0, lng: 72.8 },
  destination: { lat: 19.2, lng: 73.1 },
  avoid_hazard_types: [],
};

test('long routes and alternatives use their own road durations instead of the short-trip model', async () => {
  delete process.env.ETA_PRIORITY;
  process.env.MAPBOX_ACCESS_TOKEN = 'pk.test';
  const { server, url } = await startFakeSidecar(() => ({ status: 200, body: { eta: 48 } }));
  process.env.ETA_SIDECAR_URL = url;
  mockMapbox([
    { distance: 2258990, duration: 160200, geometry: { coordinates: [[72.8, 19.0], [73.1, 19.2]] }, legs: [] },
    { distance: 2300000, duration: 180000, geometry: { coordinates: [[72.8, 19.0], [73.2, 19.3]] }, legs: [] },
  ]);
  try {
    const res = await runRoute(base);
    assert.equal(res.status_code, 200);
    assert.equal(res.data.eta_source, 'mapbox');
    assert.equal(res.data.eta_minutes, 2670);
    assert.equal(res.data.alternatives[0].eta_minutes, 2670);
    assert.equal(res.data.alternatives[1].eta_minutes, 3000);
  } finally { server.close(); }
});

test('long route without road duration uses distance-based fallback, not the short-trip model', async () => {
  delete process.env.ETA_PRIORITY;
  process.env.MAPBOX_ACCESS_TOKEN = 'pk.test';
  const { server, url } = await startFakeSidecar(() => ({ status: 200, body: { eta: 48 } }));
  process.env.ETA_SIDECAR_URL = url;
  mockMapbox([{ distance: 2258990, geometry: { coordinates: [[72.8, 19.0], [73.1, 19.2]] }, legs: [] }]);
  try {
    const res = await runRoute(base);
    assert.equal(res.status_code, 200);
    assert.equal(res.data.eta_source, 'heuristic');
    assert.ok(res.data.eta_minutes > 3000);
  } finally { server.close(); }
});

test('default (model priority): model drives eta_minutes; Mapbox duration preserved separately', async () => {
  delete process.env.ETA_PRIORITY; // default = model
  process.env.MAPBOX_ACCESS_TOKEN = 'pk.test';
  const { server, url } = await startFakeSidecar(() => ({ status: 200, body: { eta: 35 } }));
  process.env.ETA_SIDECAR_URL = url;
  const route = {
    distance: 90000,
    duration: 3000, // 3000 s = 50 min
    geometry: { coordinates: [[72.8, 19.0], [73.1, 19.2]] },
    legs: [],
  };
  mockMapbox([route]);
  try {
    const res = await runRoute(base);
    assert.equal(res.status_code, 200);
    assert.equal(res.data.eta_source, 'model');       // model is the ETA
    assert.equal(res.data.eta_minutes, 35);
    assert.equal(res.data.ml_eta_minutes, 35);
    assert.equal(res.data.road_duration_min, 50);     // Mapbox duration kept, not discarded
  } finally {
    server.close();
  }
});

test('each alternative independently falls back to its road ETA when the model differs by 2x', async () => {
  delete process.env.ETA_PRIORITY;
  process.env.MAPBOX_ACCESS_TOKEN = 'pk.test';
  const { server, url } = await startFakeSidecar((req, body) => ({ status: 200, body: { eta: body.distance_km === 30 ? 10 : 55 } }));
  process.env.ETA_SIDECAR_URL = url;
  mockMapbox([
    { distance: 30000, duration: 3000, geometry: { coordinates: [[72.8, 19.0], [73.1, 19.2]] }, legs: [] },
    { distance: 40000, duration: 3600, geometry: { coordinates: [[72.8, 19.0], [73.2, 19.3]] }, legs: [] },
  ]);
  try {
    const res = await runRoute(base);
    assert.equal(res.data.eta_minutes, 50);
    assert.equal(res.data.eta_source, 'mapbox');
    assert.equal(res.data.alternatives[0].eta_minutes, 50);
    assert.equal(res.data.alternatives[1].eta_minutes, 55);
    assert.equal(res.data.alternatives[1].eta_source, 'model');
  } finally { server.close(); }
});

test('ETA_PRIORITY=mapbox: Mapbox road duration becomes eta_minutes', async () => {
  process.env.ETA_PRIORITY = 'mapbox';
  process.env.MAPBOX_ACCESS_TOKEN = 'pk.test';
  const { server, url } = await startFakeSidecar(() => ({ status: 200, body: { eta: 7 } }));
  process.env.ETA_SIDECAR_URL = url;
  const route = {
    distance: 90000,
    duration: 3000,
    geometry: { coordinates: [[72.8, 19.0], [73.1, 19.2]] },
    legs: [],
  };
  mockMapbox([route]);
  try {
    const res = await runRoute(base);
    assert.equal(res.data.eta_source, 'mapbox');
    assert.equal(res.data.eta_minutes, 50);
    assert.equal(res.data.road_duration_min, 50);
    assert.equal(res.data.ml_eta_minutes, 7);         // model still ran, kept separate
  } finally {
    server.close();
  }
});

test('model unavailable: falls back to Mapbox road duration (eta_source=mapbox)', async () => {
  delete process.env.ETA_PRIORITY; // model preferred, but sidecar down
  process.env.MAPBOX_ACCESS_TOKEN = 'pk.test';
  process.env.ETA_SIDECAR_URL = 'http://127.0.0.1:1';
  const route = {
    distance: 90000, duration: 3000,
    geometry: { coordinates: [[72.8, 19.0], [73.1, 19.2]] }, legs: [],
  };
  mockMapbox([route]);
  const res = await runRoute(base);
  assert.equal(res.data.eta_source, 'mapbox');
  assert.equal(res.data.eta_minutes, 50);
  assert.equal(res.data.ml_eta_minutes, undefined);
});

test('no Mapbox duration (degraded) uses the model: eta_source=model', async () => {
  delete process.env.MAPBOX_ACCESS_TOKEN; // force degraded straight-line
  const { server, url } = await startFakeSidecar(() => ({ status: 200, body: { eta: 12.5 } }));
  process.env.ETA_SIDECAR_URL = url;
  global.fetch = realFetch; // sidecar only; no Mapbox
  try {
    const res = await runRoute(base);
    assert.equal(res.status_code, 200);
    assert.equal(res.data.eta_source, 'model');
    assert.equal(res.data.eta_minutes, 12.5);
    assert.equal(res.data.ml_eta_minutes, 12.5);
    assert.equal(res.data.road_duration_min, undefined);
  } finally {
    server.close();
  }
});

test('no Mapbox duration and no sidecar uses the heuristic: eta_source=heuristic', async () => {
  delete process.env.MAPBOX_ACCESS_TOKEN;
  process.env.ETA_SIDECAR_URL = 'http://127.0.0.1:1';
  global.fetch = realFetch;
  const res = await runRoute(base);
  assert.equal(res.status_code, 200);
  assert.equal(res.data.eta_source, 'heuristic');
  assert.ok(res.data.eta_minutes > 0);
  assert.equal(res.data.road_duration_min, undefined);
});

test('missing Mapbox duration never becomes a fabricated road duration', async () => {
  // Mapbox returns a route with duration undefined -> no road duration; sidecar down.
  process.env.MAPBOX_ACCESS_TOKEN = 'pk.test';
  process.env.ETA_SIDECAR_URL = 'http://127.0.0.1:1';
  mockMapbox([{ distance: 90000, geometry: { coordinates: [[72.8, 19.0], [73.1, 19.2]] }, legs: [] }]);
  const res = await runRoute(base);
  assert.equal(res.status_code, 200);
  assert.notEqual(res.data.eta_source, 'mapbox');
  assert.equal(res.data.road_duration_min, undefined);
});
