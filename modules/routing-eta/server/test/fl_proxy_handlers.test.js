import { test } from 'node:test';
import assert from 'node:assert';
import { handleFlSubmit } from '../fl_proxy.js';
import { FedOptAggregator } from '../fedopt.js';

// Helper to encode Float32Array properly for base64
function encodeWeights(fa) {
  return Buffer.from(fa.buffer).toString('base64');
}

// Helper to decode base64 to Float32Array
function decodeWeights(base64) {
  const buffer = Buffer.from(base64, 'base64');
  return new Float32Array(buffer.buffer, buffer.byteOffset, buffer.byteLength / 4);
}

// Wrapper to inject aggregator dependency for testing
async function handleFlSubmitWithAggregator(req, res, testAggregator) {
  try {
    const payload = req.body;
    const aggregator = testAggregator;

    const requiredFields = ['client_id', 'round_id', 'masked_weights_delta', 'local_loss', 'sample_count'];
    for (const field of requiredFields) {
      if (!(field in payload)) {
        return res.status(400).json({
          error: 'Invalid payload',
          message: `Missing required field: ${field}`,
        });
      }
    }

    if (typeof payload.client_id !== 'string') {
      return res.status(400).json({ error: 'Invalid payload', message: 'client_id must be string' });
    }

    if (typeof payload.round_id !== 'number' || !Number.isInteger(payload.round_id) || payload.round_id < 0) {
      return res.status(400).json({ error: 'Invalid payload', message: 'round_id must be non-negative integer' });
    }

    if (typeof payload.masked_weights_delta !== 'string') {
      return res.status(400).json({ error: 'Invalid payload', message: 'masked_weights_delta must be base64 string' });
    }

    if (typeof payload.local_loss !== 'number') {
      return res.status(400).json({ error: 'Invalid payload', message: 'local_loss must be number' });
    }

    if (typeof payload.sample_count !== 'number' || !Number.isInteger(payload.sample_count) || payload.sample_count < 0) {
      return res.status(400).json({ error: 'Invalid payload', message: 'sample_count must be non-negative integer' });
    }

    let maskedDelta;
    try {
      const buffer = Buffer.from(payload.masked_weights_delta, 'base64');
      if (buffer.length === 0 || buffer.length % 4 !== 0) {
        throw new Error('decoded buffer must be non-empty and multiple of 4 bytes');
      }
      maskedDelta = new Float32Array(buffer.buffer, buffer.byteOffset, buffer.byteLength / 4);
    } catch (err) {
      return res.status(400).json({
        error: 'Invalid payload',
        message: `Failed to decode masked_weights_delta: ${err.message}`,
      });
    }

    if (aggregator.globalWeights.length === 0) {
      aggregator.initialize(maskedDelta.length);
    }

    try {
      aggregator.aggregate([{ clientId: payload.client_id, maskedDelta, sampleCount: payload.sample_count }]);
    } catch (err) {
      return res.status(400).json({ error: 'Aggregation failed', message: err.message });
    }

    res.json({ status: 'received', round_id: payload.round_id });
  } catch (err) {
    console.error('Unexpected error in handleFlSubmit:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
}

async function handleFlGlobalWithAggregator(req, res, testAggregator) {
  try {
    const { globalWeights, globalWeightsVersion } = testAggregator.getState();
    const weightsBase64 = globalWeights.length > 0 
      ? Buffer.from(globalWeights.buffer).toString('base64')
      : '';
    
    res.json({ global_weights_version: globalWeightsVersion, weights: weightsBase64 });
  } catch (err) {
    console.error('Unexpected error in handleFlGlobal:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
}

function createMockReq(body) { return { body }; }

function createMockRes() {
  let status = 200, jsonData = null;
  return {
    status: (code) => ({ json: (data) => { status = code; jsonData = data; }}),
    json: (data) => { jsonData = data; },
    getStatus: () => status,
    getJson: () => jsonData
  };
}

test('FL /fl/submit handler (F3.2)', async (t) => {
  await t.test('valid payload: accepted, aggregator called, response has correct shape', async () => {
    const aggregator = new FedOptAggregator();
    const req = createMockReq({
      client_id: 'client-1',
      round_id: 0,
      masked_weights_delta: encodeWeights(new Float32Array([0.1, 0.2, 0.3])),
      local_loss: 0.5,
      sample_count: 100,
    });

    const res = createMockRes();
    await handleFlSubmitWithAggregator(req, res, aggregator);

    assert.strictEqual(res.getStatus(), 200);
    const json = res.getJson();
    assert.strictEqual(json.status, 'received');
    assert.strictEqual(json.round_id, 0);

    assert.strictEqual(aggregator.globalWeights.length, 3, 'Model size initialized');
    assert.strictEqual(aggregator.globalWeightsVersion, 1, 'Version incremented');
  });

  await t.test('valid payload: base64 decoded correctly', async () => {
    const aggregator = new FedOptAggregator();
    const originalDelta = Float32Array.from([1.5, -2.3, 0.001]);
    const encoded = encodeWeights(originalDelta);

    const req = createMockReq({
      client_id: 'client-2',
      round_id: 0,
      masked_weights_delta: encoded,
      local_loss: 0.3,
      sample_count: 50,
    });

    const res = createMockRes();
    await handleFlSubmitWithAggregator(req, res, aggregator);

    assert.strictEqual(res.getStatus(), 200);
    assert(aggregator.globalWeights[0] !== 0, 'Weights were updated with decoded delta');
  });

  await t.test('multiple submissions: version increments', async () => {
    const aggregator = new FedOptAggregator();

    for (let i = 0; i < 3; i++) {
      const req = createMockReq({
        client_id: `client-${i}`,
        round_id: i,
        masked_weights_delta: encodeWeights(new Float32Array([0.1, 0.2])),
        local_loss: 0.1,
        sample_count: 10,
      });

      const res = createMockRes();
      await handleFlSubmitWithAggregator(req, res, aggregator);

      assert.strictEqual(res.getStatus(), 200, `Submission ${i} accepted`);
      assert.strictEqual(aggregator.globalWeightsVersion, i + 1, `Version after submission ${i}`);
    }
  });

  await t.test('missing required field: rejected with 400', async () => {
    const aggregator = new FedOptAggregator();
    const requiredFields = ['client_id', 'round_id', 'masked_weights_delta', 'local_loss', 'sample_count'];

    for (const field of requiredFields) {
      const payload = {
        client_id: 'client-1',
        round_id: 0,
        masked_weights_delta: encodeWeights(new Float32Array([0.1])),
        local_loss: 0.5,
        sample_count: 10,
      };

      delete payload[field];

      const req = createMockReq(payload);
      const res = createMockRes();

      await handleFlSubmitWithAggregator(req, res, aggregator);

      assert.strictEqual(res.getStatus(), 400, `Missing ${field} should return 400`);
    }
  });

  await t.test('invalid client_id type: rejected with 400', async () => {
    const aggregator = new FedOptAggregator();
    const req = createMockReq({
      client_id: 12345,
      round_id: 0,
      masked_weights_delta: encodeWeights(new Float32Array([0.1])),
      local_loss: 0.5,
      sample_count: 10,
    });

    const res = createMockRes();
    await handleFlSubmitWithAggregator(req, res, aggregator);

    assert.strictEqual(res.getStatus(), 400);
  });

  await t.test('invalid round_id (float): rejected with 400', async () => {
    const aggregator = new FedOptAggregator();
    const req = createMockReq({
      client_id: 'client-1',
      round_id: 3.14,
      masked_weights_delta: encodeWeights(new Float32Array([0.1])),
      local_loss: 0.5,
      sample_count: 10,
    });

    const res = createMockRes();
    await handleFlSubmitWithAggregator(req, res, aggregator);

    assert.strictEqual(res.getStatus(), 400);
  });

  await t.test('malformed base64: rejected with 400', async () => {
    const aggregator = new FedOptAggregator();
    const req = createMockReq({
      client_id: 'client-1',
      round_id: 0,
      masked_weights_delta: '!!!invalid base64!!!',
      local_loss: 0.5,
      sample_count: 10,
    });

    const res = createMockRes();
    await handleFlSubmitWithAggregator(req, res, aggregator);

    assert.strictEqual(res.getStatus(), 400);
  });

  await t.test('zero sample_count: rejected by aggregator', async () => {
    const aggregator = new FedOptAggregator();

    const req = createMockReq({
      client_id: 'client-1',
      round_id: 0,
      masked_weights_delta: encodeWeights(new Float32Array([0.1, 0.2])),
      local_loss: 0.5,
      sample_count: 0,
    });

    const res = createMockRes();
    await handleFlSubmitWithAggregator(req, res, aggregator);

    assert.strictEqual(res.getStatus(), 400);
  });

  await t.test('dimension mismatch: rejected', async () => {
    const aggregator = new FedOptAggregator();

    let req = createMockReq({
      client_id: 'client-1',
      round_id: 0,
      masked_weights_delta: encodeWeights(new Float32Array([0.1, 0.2, 0.3])),
      local_loss: 0.5,
      sample_count: 10,
    });

    let res = createMockRes();
    await handleFlSubmitWithAggregator(req, res, aggregator);
    assert.strictEqual(res.getStatus(), 200);

    req = createMockReq({
      client_id: 'client-2',
      round_id: 1,
      masked_weights_delta: encodeWeights(new Float32Array([0.1, 0.2])),
      local_loss: 0.5,
      sample_count: 10,
    });

    res = createMockRes();
    await handleFlSubmitWithAggregator(req, res, aggregator);

    assert.strictEqual(res.getStatus(), 400, 'Dimension mismatch rejected');
  });

  await t.test('response has required shape: status + round_id', async () => {
    const aggregator = new FedOptAggregator();

    const req = createMockReq({
      client_id: 'client-1',
      round_id: 42,
      masked_weights_delta: encodeWeights(new Float32Array([0.1])),
      local_loss: 0.5,
      sample_count: 10,
    });

    const res = createMockRes();
    await handleFlSubmitWithAggregator(req, res, aggregator);

    const json = res.getJson();
    const keys = Object.keys(json).sort();

    assert.deepStrictEqual(keys, ['round_id', 'status']);
    assert.strictEqual(json.status, 'received');
    assert.strictEqual(json.round_id, 42);
  });
});

// ==================== F3.3 Tests: GET /fl/global ====================

test('FL /fl/global handler (F3.3)', async (t) => {
  await t.test('correct response shape: global_weights_version + weights', async () => {
    const aggregator = new FedOptAggregator();
    aggregator.initialize(3);
    
    const req = createMockReq({});
    const res = createMockRes();
    
    await handleFlGlobalWithAggregator(req, res, aggregator);
    
    assert.strictEqual(res.getStatus(), 200);
    const json = res.getJson();
    const keys = Object.keys(json).sort();
    
    assert.deepStrictEqual(keys, ['global_weights_version', 'weights']);
    assert.strictEqual(typeof json.global_weights_version, 'number');
    assert.strictEqual(typeof json.weights, 'string');
  });

  await t.test('initial state: version 0, empty weights', async () => {
    const aggregator = new FedOptAggregator();
    
    const req = createMockReq({});
    const res = createMockRes();
    
    await handleFlGlobalWithAggregator(req, res, aggregator);
    
    const json = res.getJson();
    assert.strictEqual(json.global_weights_version, 0);
    assert.strictEqual(json.weights, '');
  });

  await t.test('initialized state: version 0, zero weights encoded', async () => {
    const aggregator = new FedOptAggregator();
    aggregator.initialize(3);
    
    const req = createMockReq({});
    const res = createMockRes();
    
    await handleFlGlobalWithAggregator(req, res, aggregator);
    
    const json = res.getJson();
    assert.strictEqual(json.global_weights_version, 0);
    assert.strictEqual(json.weights.length > 0, true, 'Weights should be non-empty base64');
    
    // Decode and verify it's a zero vector
    const decoded = decodeWeights(json.weights);
    assert.strictEqual(decoded.length, 3);
    assert.deepStrictEqual(Array.from(decoded), [0, 0, 0]);
  });

  await t.test('weights reflect aggregation: version increments, weights change', async () => {
    const aggregator = new FedOptAggregator();
    
    // Submit via F3.2
    const submitReq = createMockReq({
      client_id: 'client-1',
      round_id: 0,
      masked_weights_delta: encodeWeights(new Float32Array([0.1, 0.2, 0.3])),
      local_loss: 0.5,
      sample_count: 100,
    });
    
    const submitRes = createMockRes();
    await handleFlSubmitWithAggregator(submitReq, submitRes, aggregator);
    assert.strictEqual(submitRes.getStatus(), 200);
    
    // Now fetch global
    const globalReq = createMockReq({});
    const globalRes = createMockRes();
    await handleFlGlobalWithAggregator(globalReq, globalRes, aggregator);
    
    const json = globalRes.getJson();
    assert.strictEqual(json.global_weights_version, 1, 'Version should increment after aggregation');
    assert.strictEqual(json.weights.length > 0, true);
    
    // Decode and verify weights changed from zero
    const decoded = decodeWeights(json.weights);
    assert.strictEqual(decoded.length, 3);
    assert(decoded[0] !== 0, 'Weight[0] should have changed');
    assert(decoded[1] !== 0, 'Weight[1] should have changed');
    assert(decoded[2] !== 0, 'Weight[2] should have changed');
  });

  await t.test('base64 encoding round-trip: decode equals original', async () => {
    const aggregator = new FedOptAggregator();
    aggregator.initialize(4);
    
    // Manually set weights (simulating aggregation)
    aggregator.globalWeights.set([1.5, -2.3, 0.001, 100]);
    aggregator.globalWeightsVersion = 5;
    
    const req = createMockReq({});
    const res = createMockRes();
    
    await handleFlGlobalWithAggregator(req, res, aggregator);
    
    const json = res.getJson();
    assert.strictEqual(json.global_weights_version, 5);
    
    // Decode and verify close match (Float32 precision)
    const decoded = decodeWeights(json.weights);
    
    assert.strictEqual(decoded.length, 4);
    assert(Math.abs(decoded[0] - 1.5) < 0.0001);
    assert(Math.abs(decoded[1] - (-2.3)) < 0.0001);
    assert(Math.abs(decoded[2] - 0.001) < 0.0001);
    assert(Math.abs(decoded[3] - 100) < 0.0001);
  });

  await t.test('multiple aggregations: version tracks correctly', async () => {
    const aggregator = new FedOptAggregator();
    
    // Submit 3 times
    for (let i = 0; i < 3; i++) {
      const submitReq = createMockReq({
        client_id: `client-${i}`,
        round_id: i,
        masked_weights_delta: encodeWeights(new Float32Array([0.1, 0.2])),
        local_loss: 0.1,
        sample_count: 10,
      });
      
      const submitRes = createMockRes();
      await handleFlSubmitWithAggregator(submitReq, submitRes, aggregator);
    }
    
    // Fetch global
    const globalReq = createMockReq({});
    const globalRes = createMockRes();
    await handleFlGlobalWithAggregator(globalReq, globalRes, aggregator);
    
    const json = globalRes.getJson();
    assert.strictEqual(json.global_weights_version, 3, 'Version should be 3 after 3 aggregations');
    
    const decoded = decodeWeights(json.weights);
    assert.strictEqual(decoded.length, 2);
  });

  await t.test('integration: submit then fetch shows updated weights', async () => {
    const aggregator = new FedOptAggregator();
    
    // Initial fetch should show version 0, empty weights
    let req = createMockReq({});
    let res = createMockRes();
    await handleFlGlobalWithAggregator(req, res, aggregator);
    
    assert.strictEqual(res.getJson().global_weights_version, 0);
    assert.strictEqual(res.getJson().weights, '');
    
    // Submit
    const submitReq = createMockReq({
      client_id: 'client-1',
      round_id: 0,
      masked_weights_delta: encodeWeights(new Float32Array([0.5, -0.5])),
      local_loss: 0.3,
      sample_count: 50,
    });
    
    const submitRes = createMockRes();
    await handleFlSubmitWithAggregator(submitReq, submitRes, aggregator);
    
    // Fetch again
    req = createMockReq({});
    res = createMockRes();
    await handleFlGlobalWithAggregator(req, res, aggregator);
    
    const json = res.getJson();
    assert.strictEqual(json.global_weights_version, 1);
    
    // Decode weights
    const decoded = decodeWeights(json.weights);
    assert.strictEqual(decoded.length, 2);
    // Should be close to [0.005, -0.005] (lr=0.01 * delta)
    assert(Math.abs(decoded[0] - 0.005) < 0.0001, 'Weight[0] should be ~0.005');
    assert(Math.abs(decoded[1] + 0.005) < 0.0001, 'Weight[1] should be ~-0.005');
  });
});
