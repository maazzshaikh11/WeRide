// Guards on the REAL route validator. The older contract test re-implements it,
// so these cases were never exercised.
import { test } from 'node:test';
import assert from 'node:assert';
import { validateRouteResponse } from '../astar.js';

const ok = (o = {}) => ({
  route_id: 'r1',
  path_points: [
    [19.04, 72.82],
    [18.75, 73.4],
  ],
  distance_km: 84.2,
  eta_minutes: 125,
  safety_score: 0.91,
  recalculated_at_hlc: '1700000000000:0',
  ...o,
});

test('route contract rejects non-finite numbers', async (t) => {
  await t.test('NaN distance', () => {
    assert.throws(() => validateRouteResponse(ok({ distance_km: NaN })));
  });
  await t.test('Infinity eta', () => {
    assert.throws(() => validateRouteResponse(ok({ eta_minutes: Infinity })));
  });
  await t.test('NaN safety score', () => {
    assert.throws(() => validateRouteResponse(ok({ safety_score: NaN })));
  });
  await t.test('NaN coordinate', () => {
    assert.throws(() => validateRouteResponse(ok({ path_points: [[NaN, 72.8], [18.7, 73.4]] })));
  });
  await t.test('coordinate out of range', () => {
    assert.throws(() => validateRouteResponse(ok({ path_points: [[190, 72.8], [18.7, 73.4]] })));
  });
  await t.test('a valid response still passes', () => {
    assert.doesNotThrow(() => validateRouteResponse(ok()));
  });
});

test('route contract rejects an empty or single-point path', async (t) => {
  await t.test('empty', () => {
    assert.throws(() => validateRouteResponse(ok({ path_points: [] })));
  });
  await t.test('one point', () => {
    assert.throws(() => validateRouteResponse(ok({ path_points: [[19.04, 72.82]] })));
  });
});
