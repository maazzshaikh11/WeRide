import { test } from 'node:test';
import assert from 'node:assert';
import { FedOptAggregator } from '../fedopt.js';

test('FedOpt aggregator (F3.1)', async (t) => {
  await t.test('initialization', () => {
    const agg = new FedOptAggregator();
    
    // Initially empty
    assert.strictEqual(agg.globalWeights.length, 0);
    assert.strictEqual(agg.globalWeightsVersion, 0);
    
    // Initialize with model size
    agg.initialize(5);
    assert.strictEqual(agg.globalWeights.length, 5);
    assert.deepStrictEqual(agg.globalWeights, new Float32Array(5)); // All zeros
    assert.strictEqual(agg.globalWeightsVersion, 0);
  });

  await t.test('weighted mean correctness', () => {
    const agg = new FedOptAggregator();
    agg.initialize(3);
    
    // Set initial weights to [1, 2, 3] for easy tracking
    agg.globalWeights[0] = 1.0;
    agg.globalWeights[1] = 2.0;
    agg.globalWeights[2] = 3.0;
    
    // Two clients with different deltas and sample counts
    const deltas = [
      {
        clientId: 'client-1',
        maskedDelta: Float32Array.from([0.1, 0.2, 0.3]),
        sampleCount: 100, // 100/150 = 2/3
      },
      {
        clientId: 'client-2',
        maskedDelta: Float32Array.from([0.3, 0.3, 0.3]),
        sampleCount: 50, // 50/150 = 1/3
      },
    ];
    
    const result = agg.aggregate(deltas, 1.0); // lr=1.0 for easy math
    
    // Weighted average delta: (0.1 * 2/3 + 0.3 * 1/3, 0.2 * 2/3 + 0.3 * 1/3, 0.3 * 2/3 + 0.3 * 1/3)
    // = (0.0667 + 0.1, 0.1333 + 0.1, 0.2 + 0.1)
    // = (0.1667, 0.2333, 0.3)
    // New weights = old + lr * avg_delta = [1 + 0.1667, 2 + 0.2333, 3 + 0.3]
    const expected = Float32Array.from([1.1667, 2.2333, 3.3]);
    
    for (let i = 0; i < 3; i++) {
      assert(Math.abs(result.globalWeights[i] - expected[i]) < 0.01, 
        `Weight[${i}]: expected ~${expected[i]}, got ${result.globalWeights[i]}`);
    }
  });

  await t.test('version increment', () => {
    const agg = new FedOptAggregator();
    agg.initialize(2);
    assert.strictEqual(agg.globalWeightsVersion, 0);
    
    agg.aggregate([
      { clientId: 'c1', maskedDelta: Float32Array.from([0.1, 0.2]), sampleCount: 10 },
    ]);
    assert.strictEqual(agg.globalWeightsVersion, 1);
    
    agg.aggregate([
      { clientId: 'c1', maskedDelta: Float32Array.from([0.05, 0.1]), sampleCount: 10 },
    ]);
    assert.strictEqual(agg.globalWeightsVersion, 2);
  });

  await t.test('multiple clients aggregation', () => {
    const agg = new FedOptAggregator();
    agg.initialize(2);
    
    const deltas = [
      { clientId: 'c1', maskedDelta: Float32Array.from([1.0, 0.0]), sampleCount: 50 },
      { clientId: 'c2', maskedDelta: Float32Array.from([0.0, 1.0]), sampleCount: 30 },
      { clientId: 'c3', maskedDelta: Float32Array.from([0.0, 0.0]), sampleCount: 20 },
    ];
    
    const result = agg.aggregate(deltas, 1.0);
    
    // Total samples: 100
    // Weighted avg: (1.0 * 50/100 + 0 + 0, 0 + 1.0 * 30/100 + 0) = (0.5, 0.3)
    assert(Math.abs(result.globalWeights[0] - 0.5) < 0.001);
    assert(Math.abs(result.globalWeights[1] - 0.3) < 0.001);
  });

  await t.test('empty/partial participation', () => {
    const agg = new FedOptAggregator();
    agg.initialize(2);
    
    // All clients have zero sampleCount (edge case but valid - no training data)
    const deltas = [
      { clientId: 'c1', maskedDelta: Float32Array.from([0.1, 0.2]), sampleCount: 0 },
      { clientId: 'c2', maskedDelta: Float32Array.from([0.3, 0.4]), sampleCount: 0 },
    ];
    
    assert.throws(
      () => agg.aggregate(deltas),
      /total sample count is zero/,
      'Should throw on zero total samples'
    );
  });

  await t.test('no div-by-zero on zero samples', () => {
    const agg = new FedOptAggregator();
    agg.initialize(2);
    
    assert.throws(
      () => agg.aggregate([
        { clientId: 'c1', maskedDelta: Float32Array.from([0.1, 0.2]), sampleCount: 0 },
      ]),
      /total sample count is zero/,
      'Should not divide by zero'
    );
  });

  await t.test('dimension mismatch detection', () => {
    const agg = new FedOptAggregator();
    agg.initialize(3);
    
    assert.throws(
      () => agg.aggregate([
        { clientId: 'c1', maskedDelta: Float32Array.from([0.1, 0.2]), sampleCount: 10 }, // Wrong size
      ]),
      /delta dimension .* does not match model size/,
      'Should reject dimension mismatch'
    );
  });

  await t.test('empty deltas array rejection', () => {
    const agg = new FedOptAggregator();
    agg.initialize(2);
    
    assert.throws(
      () => agg.aggregate([]),
      /deltas array is empty/,
      'Should reject empty deltas'
    );
  });

  await t.test('getState returns current state', () => {
    const agg = new FedOptAggregator();
    agg.initialize(2);
    
    agg.aggregate([
      { clientId: 'c1', maskedDelta: Float32Array.from([0.1, 0.2]), sampleCount: 10 },
    ]);
    
    const state = agg.getState();
    assert.strictEqual(state.globalWeightsVersion, 1);
    assert(state.globalWeights instanceof Float32Array);
    assert.strictEqual(state.globalWeights.length, 2);
  });

  await t.test('learning rate affects update magnitude', () => {
    const agg1 = new FedOptAggregator();
    agg1.initialize(1);
    agg1.aggregate(
      [{ clientId: 'c1', maskedDelta: Float32Array.from([1.0]), sampleCount: 10 }],
      0.1 // Small learning rate
    );
    
    const agg2 = new FedOptAggregator();
    agg2.initialize(1);
    agg2.aggregate(
      [{ clientId: 'c1', maskedDelta: Float32Array.from([1.0]), sampleCount: 10 }],
      0.5 // Larger learning rate
    );
    
    // agg2 should have larger update
    assert(agg2.globalWeights[0] > agg1.globalWeights[0],
      'Larger learning rate should produce larger weight update');
  });

  await t.test('negative sample count rejection', () => {
    const agg = new FedOptAggregator();
    agg.initialize(2);
    
    assert.throws(
      () => agg.aggregate([
        { clientId: 'c1', maskedDelta: Float32Array.from([0.1, 0.2]), sampleCount: -5 },
      ]),
      /sampleCount must be non-negative/,
      'Should reject negative sample count'
    );
  });

  await t.test('reset clears state', () => {
    const agg = new FedOptAggregator();
    agg.initialize(3);
    agg.aggregate([
      { clientId: 'c1', maskedDelta: Float32Array.from([0.1, 0.2, 0.3]), sampleCount: 10 },
    ]);
    
    assert.strictEqual(agg.globalWeightsVersion, 1);
    assert(agg.globalWeights[0] !== 0);
    
    agg.reset();
    assert.strictEqual(agg.globalWeights.length, 0);
    assert.strictEqual(agg.globalWeightsVersion, 0);
  });
});
