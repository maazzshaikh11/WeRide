/**
 * GET /vox/turn — short-lived coturn `use-auth-secret` credentials.
 *
 * The TURN shared secret stays on the server; the client only ever receives a
 * time-limited username + HMAC credential. No network, no Firebase.
 */
import { test, beforeEach, afterEach } from 'node:test';
import { strict as assert } from 'node:assert';
import crypto from 'node:crypto';

import { mintTurnCredentials, voxTurnHandler } from '../vox_turn.js';

const ENV_KEYS = ['TURN_AUTH_SECRET', 'TURN_URLS', 'NODE_ENV'];
const saved = {};

beforeEach(() => {
  for (const k of ENV_KEYS) saved[k] = process.env[k];
  delete process.env.TURN_AUTH_SECRET;
  delete process.env.TURN_URLS;
});

afterEach(() => {
  for (const k of ENV_KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

function mockRes() {
  const res = {};
  res.json = function (data) {
    this.data = data;
    this.status_code = 200;
    return this;
  };
  res.status = function (code) {
    this.status_code = code;
    return { json: (data) => ((res.data = data), res) };
  };
  return res;
}

// Fixed instant: 1700000000 epoch seconds. Independent value checked with
// `printf '1700003600' | openssl dgst -sha1 -hmac 'test-secret' -binary | base64`.
const NOW = 1_700_000_000_000;
const SECRET = 'test-secret';
const EXPECTED_USERNAME = '1700003600';
const EXPECTED_CREDENTIAL = 'gVY/1zMgKISiRHdrzD1pbFO2RSc=';

test('mintTurnCredentials is deterministic for a fixed now', () => {
  const a = mintTurnCredentials(SECRET, 3600, NOW);
  const b = mintTurnCredentials(SECRET, 3600, NOW);
  assert.deepEqual(a, b);
});

test('mintTurnCredentials: username is the expiry epoch, credential is HMAC-SHA1 base64', () => {
  assert.deepEqual(mintTurnCredentials(SECRET, 3600, NOW), {
    username: EXPECTED_USERNAME,
    credential: EXPECTED_CREDENTIAL,
  });
});

test('mintTurnCredentials: default ttl is 3600s', () => {
  assert.equal(mintTurnCredentials(SECRET, undefined, NOW).username, EXPECTED_USERNAME);
});

test('handler: configured -> 200 with trimmed urls and minted credential', () => {
  process.env.TURN_AUTH_SECRET = SECRET;
  process.env.TURN_URLS = ' turn:x:3478 , ,turn:y:3478 ';
  const res = mockRes();
  voxTurnHandler({}, res);

  assert.equal(res.status_code, 200);
  assert.deepEqual(res.data.urls, ['turn:x:3478', 'turn:y:3478']);
  assert.equal(res.data.ttl, 3600);
  assert.match(res.data.username, /^\d+$/);
  const expected = crypto
    .createHmac('sha1', SECRET)
    .update(res.data.username)
    .digest('base64');
  assert.equal(res.data.credential, expected);
});

test('handler: missing TURN_AUTH_SECRET -> 503 turn not configured', () => {
  process.env.TURN_URLS = 'turn:x:3478';
  const res = mockRes();
  voxTurnHandler({}, res);
  assert.equal(res.status_code, 503);
  assert.deepEqual(res.data, { error: 'turn not configured' });
});

test('handler: whitespace-only TURN_AUTH_SECRET -> 503 (blank is unset, not a secret)', () => {
  process.env.TURN_AUTH_SECRET = '   \t ';
  process.env.TURN_URLS = 'turn:x:3478';
  const res = mockRes();
  voxTurnHandler({}, res);
  assert.equal(res.status_code, 503);
  assert.deepEqual(res.data, { error: 'turn not configured' });
});

test('handler: empty TURN_URLS -> 503, never a fake secret', () => {
  process.env.TURN_AUTH_SECRET = SECRET;
  process.env.TURN_URLS = ' , ';
  const res = mockRes();
  voxTurnHandler({}, res);
  assert.equal(res.status_code, 503);
  assert.deepEqual(res.data, { error: 'turn not configured' });
});

test('handler: unconfigured in production -> 503 (no dev fallback)', () => {
  process.env.NODE_ENV = 'production';
  const res = mockRes();
  voxTurnHandler({}, res);
  assert.equal(res.status_code, 503);
  assert.deepEqual(res.data, { error: 'turn not configured' });
});
