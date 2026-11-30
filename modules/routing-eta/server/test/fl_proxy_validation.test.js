// Rejection paths of the REAL /fl/submit handler. The older handler test file
// re-implements the handler, so it never exercises these guards.
import { test } from 'node:test';
import assert from 'node:assert';
import { handleFlSubmit } from '../fl_proxy.js';

function encode(fa) {
  return Buffer.from(fa.buffer).toString('base64');
}

function mockRes() {
  let status = 200;
  let body = null;
  return {
    status: (code) => ({ json: (data) => { status = code; body = data; } }),
    json: (data) => { body = data; },
    getStatus: () => status,
    getBody: () => body,
  };
}

const base = {
  client_id: 'c1',
  round_id: 0,
  local_loss: 0.5,
  sample_count: 10,
};

test('FL /fl/submit rejects poisoned updates', async (t) => {
  await t.test('missing body is 400, not 500', async () => {
    const res = mockRes();
    await handleFlSubmit({ body: undefined }, res);
    assert.strictEqual(res.getStatus(), 400);
  });

  await t.test('NaN weight is rejected', async () => {
    const res = mockRes();
    await handleFlSubmit({ body: { ...base, masked_weights_delta: encode(new Float32Array([NaN])) } }, res);
    assert.strictEqual(res.getStatus(), 400);
  });

  await t.test('Infinity weight is rejected', async () => {
    const res = mockRes();
    await handleFlSubmit({ body: { ...base, masked_weights_delta: encode(new Float32Array([Infinity])) } }, res);
    assert.strictEqual(res.getStatus(), 400);
  });

  await t.test('absurd weight magnitude is rejected', async () => {
    const res = mockRes();
    await handleFlSubmit({ body: { ...base, masked_weights_delta: encode(new Float32Array([1e30])) } }, res);
    assert.strictEqual(res.getStatus(), 400);
  });

  await t.test('oversized delta cannot reshape the global model', async () => {
    const res = mockRes();
    await handleFlSubmit({ body: { ...base, masked_weights_delta: encode(new Float32Array(5000).fill(0.1)) } }, res);
    assert.strictEqual(res.getStatus(), 400);
  });
});
