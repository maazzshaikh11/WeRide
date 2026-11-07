import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildStaticMapUrl, buildTileUrl } from '../staticmap.js';

const KEY = 'k';
const P = { path: '72.83,19.15|72.84,19.16', w: '400', h: '200' };

test('builds the verified Ola static-map URL (path + style + size)', () => {
  const r = buildStaticMapUrl(P, KEY, 'https://api.olamaps.io');
  assert.ok(r.url);
  assert.match(r.url, /\/tiles\/v1\/styles\/default-light-lite\/static\/auto\/400x200\.png\?/);
  assert.match(r.url, /path=72\.83%2C19\.15%7C72\.84%2C19\.16/);
  assert.match(r.url, /api_key=k/);
  assert.equal(buildStaticMapUrl({ ...P, style: 'dark' }, KEY).url.includes('default-dark-lite'), true);
});

test('markers repeat with a named colour only', () => {
  const r = buildStaticMapUrl({ ...P, marker: ['72.83,19.15|green', '72.84,19.16|red'] }, KEY);
  assert.ok(r.url);
  assert.equal((r.url.match(/marker=/g) ?? []).length, 2);
  const bad = buildStaticMapUrl({ ...P, marker: ['72.83,19.15|#1DB954'] }, KEY);
  assert.equal(bad.error, 'marker colour is not allowed');
});

test('rejects malformed paths, sizes, and absurd point counts', () => {
  assert.match(buildStaticMapUrl({ ...P, path: '72.83' }, KEY).error, /2\.\.200/);
  assert.match(buildStaticMapUrl({ ...P, path: 'abc,def|1,2' }, KEY).error, /malformed/);
  assert.match(buildStaticMapUrl({ ...P, w: '5000' }, KEY).error, /size/);
  const many = Array.from({ length: 201 }, (_, i) => `72.${i},19.1`).join('|');
  assert.match(buildStaticMapUrl({ ...P, path: many }, KEY).error, /2\.\.200/);
});

test('bounds mode is exact and carries no path', () => {
  const r = buildStaticMapUrl({ bbox: '72.832,19.140,72.842,19.156', w: '620', h: '310' }, KEY);
  assert.ok(r.url);
  assert.match(r.url, /\/static\/72\.832,19\.140,72\.842,19\.156\/620x310\.png\?/);
  assert.doesNotMatch(r.url, /path=/);
  assert.equal(buildStaticMapUrl({ bbox: '1,2,3', w: 200, h: 100 }, KEY).error, 'bbox must be minLng,minLat,maxLng,maxLat');
  assert.equal(buildStaticMapUrl({ bbox: '3,2,1,2', w: 200, h: 100 }, KEY).error, 'bbox is not a valid box');
});

test('satellite tile URL is bounded to z14 and the tile grid', () => {
  const u = buildTileUrl(14, 11506, 7303, 'k');
  assert.match(u, /\/WebMercatorQuad\/14\/11506\/7303@1x\.png\?/);
  assert.match(u, /api_key=k$/);
  assert.equal(buildTileUrl(15, 23013, 14607, 'k'), null);
  assert.equal(buildTileUrl(14, -1, 0, 'k'), null);
  assert.equal(buildTileUrl(14, 16384, 0, 'k'), null);
  assert.equal(buildTileUrl(14, 1.5, 0, 'k'), null);
});

test('app.js imports every build* helper it uses', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
  const used = new Set([...src.matchAll(/\b(build[A-Z]\w+)\s*\(/g)].map((m) => m[1]));
  const line = src.match(/import \{([^}]+)\} from '\.\/staticmap\.js'/);
  assert.ok(line, 'app.js imports from staticmap.js');
  const imported = new Set(line[1].split(',').map((n) => n.trim()));
  for (const name of used) assert.ok(imported.has(name), `${name}() is used but not imported`);
});
