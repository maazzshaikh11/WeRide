import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildStaticMapUrl } from '../staticmap.js';

const KEY = 'k';
const P = { path: '72.83,19.15|72.84,19.16', w: '400', h: '200' };

test('builds the verified Ola static-map URL (path + style + size)', () => {
  const r = buildStaticMapUrl(P, KEY, 'https://api.olamaps.io');
  assert.ok(r.url);
  assert.match(r.url, /\/tiles\/v1\/styles\/default-light-standard\/static\/auto\/400x200\.png\?/);
  assert.match(r.url, /path=72\.83%2C19\.15%7C72\.84%2C19\.16/);
  assert.match(r.url, /api_key=k/);
  assert.equal(buildStaticMapUrl({ ...P, style: 'dark' }, KEY).url.includes('default-dark-standard'), true);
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
