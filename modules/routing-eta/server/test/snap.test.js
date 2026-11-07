import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encodePoints, parseSnapResponse, snapToRoad, SNAP_MAX_POINTS } from '../providers/ola_snap_provider.js';

const pt = (lat, lng) => ({ lat, lng });

function withKey(fn) {
  const prev = process.env.OLA_MAPS_API_KEY;
  process.env.OLA_MAPS_API_KEY = 'test-key';
  try {
    return fn();
  } finally {
    if (prev === undefined) delete process.env.OLA_MAPS_API_KEY;
    else process.env.OLA_MAPS_API_KEY = prev;
  }
}

test('encodePoints uses the documented lat,lng|lat,lng form', () => {
  assert.equal(encodePoints([pt(12.9, 77.6), pt(13, 77.7)]), '12.9,77.6|13,77.7');
});

test('parseSnapResponse accepts all three documented-ish shapes and keeps order', () => {
  assert.deepEqual(parseSnapResponse({ snappedPoints: [{ location: { lat: 1, lng: 2 } }] }, 1), [pt(1, 2)]);
  assert.deepEqual(parseSnapResponse({ snapped_points: [{ lat: 3, lng: 4 }] }, 1), [pt(3, 4)]);
  assert.deepEqual(
    parseSnapResponse({ features: [{ geometry: { coordinates: [5, 6] } }] }, 1),
    [pt(6, 5)],
  );
  // Original index restores request order.
  const shuffled = parseSnapResponse(
    { snappedPoints: [{ location: { lat: 2, lng: 2 }, originalIndex: 1 }, { location: { lat: 1, lng: 1 }, originalIndex: 0 }] },
    2,
  );
  assert.deepEqual(shuffled, [pt(1, 1), pt(2, 2)]);
  // Unknown body: null (caller keeps the free position).
  assert.equal(parseSnapResponse({ status: 'SUCCESS' }, 1), null);
  assert.equal(parseSnapResponse(null, 1), null);
});

test('unconfigured key returns null instead of calling the network', async () => {
  const prev = process.env.OLA_MAPS_API_KEY;
  delete process.env.OLA_MAPS_API_KEY;
  try {
    const out = await snapToRoad([pt(1, 1)]);
    assert.equal(out, null);
  } finally {
    if (prev !== undefined) process.env.OLA_MAPS_API_KEY = prev;
  }
});

test('batches at 100 points and concatenates the results in order', async () => {
  await withKey(async () => {
    const calls = [];
    const fetchImpl = async (url) => {
      calls.push(url);
      const points = decodeURIComponent(url.split('points=')[1].split('&')[0]).split('|').length;
      return {
        ok: true,
        json: async () => ({
          snappedPoints: Array.from({ length: points }, (_, i) => ({ location: { lat: calls.length * 1000 + i, lng: 0 } })),
        }),
      };
    };
    const input = Array.from({ length: 150 }, (_, i) => pt(i, 0));
    const out = await snapToRoad(input, { fetchImpl });
    assert.equal(calls.length, 2);
    assert.equal(out.length, 150);
    assert.deepEqual(out[0], pt(1000, 0)); // first batch, first point
    assert.deepEqual(out[149], pt(2000 + 49, 0)); // second batch, last point
  });
});

test('retries a 429 then succeeds; gives up on other errors', async () => {
  await withKey(async () => {
    let n = 0;
    const flaky = async () => {
      n += 1;
      if (n === 1) {
        const e = new Error('HTTP 429');
        e.status = 429;
        throw e;
      }
      return { ok: true, json: async () => ({ snappedPoints: [{ location: { lat: 1, lng: 1 } }] }) };
    };
    const ok = await snapToRoad([pt(1, 1)], { fetchImpl: flaky });
    assert.deepEqual(ok, [pt(1, 1)]);
    assert.equal(n, 2);

    const denied = async () => {
      const e = new Error('HTTP 401');
      e.status = 401;
      throw e;
    };
    assert.equal(await snapToRoad([pt(1, 1)], { fetchImpl: denied }), null);
  });
});

test('a recognised body with no usable coordinates is null', async () => {
  await withKey(async () => {
    const empty = async () => ({ ok: true, json: async () => ({ snappedPoints: [] }) });
    assert.equal(await snapToRoad([pt(1, 1)], { fetchImpl: empty }), null);
  });
});

test('one batch never exceeds the documented cap', async () => {
  assert.equal(SNAP_MAX_POINTS, 100);
});

test('parses the RECORDED live Ola body (docs/map/snap-probe.json)', async () => {
  const { readFileSync } = await import('node:fs');
  const { dirname, join, resolve } = await import('node:path');
  const { fileURLToPath } = await import('node:url');
  const repo = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
  const probe = JSON.parse(readFileSync(join(repo, 'docs/map/snap-probe.json'), 'utf8'));
  const body = probe.response.body;
  const expected = probe.request.points.length;
  const parsed = parseSnapResponse(body, expected);
  assert.ok(parsed, 'the live shape must be recognised');
  assert.equal(parsed.length, expected);
  // original_index restores request order and the points land on real roads.
  assert.deepEqual(parsed[0], { lat: body.snapped_points[0].location.lat, lng: body.snapped_points[0].location.lng });
  for (const p of parsed) {
    assert.ok(Math.abs(p.lat - probe.request.points[0].lat) < 0.01);
  }
});

test('the server-side snap quota is 400/hour per uid and 429s beyond it', async () => {
  const { loadSecurityConfig } = await import('../security/config.js');
  const { KeyedLimiter } = await import('../security/token_bucket.js');
  const cfg = loadSecurityConfig({ NODE_ENV: 'test' });
  assert.equal(cfg.limits.snap.capacity, 400);
  const limiter = new KeyedLimiter({ ...cfg.limits.snap, now: () => 0 });
  for (let i = 0; i < 400; i += 1) assert.equal(limiter.take('u1'), true);
  assert.equal(limiter.take('u1'), false); // the 401st in the window is a 429
  assert.equal(limiter.take('u2'), true); // one rider cannot spend another's quota
});
