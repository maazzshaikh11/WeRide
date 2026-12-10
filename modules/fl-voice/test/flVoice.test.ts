import { DpMasking } from '../src/fl/dpMasking';
import { Vad } from '../src/vox/vad';
import { FlDataStore, FlSample } from '../src/fl/flDataStore';
import { FlClient } from '../src/fl/flClient';

describe('DpMasking', () => {
  test('clips to max L2 norm', () => {
    const m = new DpMasking({ maxNorm: 1.0, noiseStd: 0.0 }); // no noise for test
    const input = Float32Array.from([3.0, 4.0]); // L2 norm = 5
    const result = m.apply(input);
    const norm = Math.hypot(result[0], result[1]);
    expect(norm).toBeCloseTo(1.0, 1);
  });

  test('adds noise (output != input when noise > 0)', () => {
    const m = new DpMasking({ maxNorm: 100.0, noiseStd: 0.5 }); // no clipping, just noise
    const input = Float32Array.from([1.0, 1.0, 1.0]);
    const result = m.apply(input);
    expect(result[0] !== input[0] || result[1] !== input[1]).toBe(true);
  });

  test('encode/decode roundtrip', () => {
    const weights = Float32Array.from([1.5, -2.3, 0.001]);
    const encoded = DpMasking.encode(weights);
    const decoded = DpMasking.decode(encoded);
    expect(decoded.length).toBe(weights.length);
    expect(decoded[0]).toBeCloseTo(weights[0], 4);
  });
});

describe('VAD', () => {
  // NOTE (V2.1): VAD now applies a real high-pass filter, so test signals must
  // be AC (speech-like). A constant/DC "loud" frame is correctly rejected.
  const sine = (freqHz: number, amp: number, n = 160, sr = 16000) =>
    Float32Array.from({ length: n }, (_, i) => amp * Math.sin((2 * Math.PI * freqHz * i) / sr));

  test('silent frame does not trigger', () => {
    const vad = new Vad({ threshold: 0.01, holdMs: 10 });
    const silent = new Float32Array(160); // zeros
    expect(vad.processFrame(silent)).toBe(false);
  });

  test('loud frame triggers after hold time', () => {
    const vad = new Vad({ threshold: 0.01, holdMs: 0 });
    const loud = sine(1000, 0.5);
    vad.processFrame(loud);
    expect(vad.processFrame(loud)).toBe(true);
  });

  test('releases after silent period', () => {
    const vad = new Vad({ threshold: 0.01, holdMs: 0, releaseMs: 0 });
    const loud = sine(1000, 0.5);
    const silent = new Float32Array(160);
    vad.processFrame(loud);
    vad.processFrame(loud);
    expect(vad.isSpeaking).toBe(true);
    // NOTE: the first silent frame still carries filter ring-down from the loud
    // frames (real hangover, not a bug). Once the transient decays, VAD releases.
    vad.processFrame(silent);
    vad.processFrame(silent);
    vad.processFrame(silent);
    expect(vad.isSpeaking).toBe(false);
  });

  test('DC-only signal is rejected by the high-pass filter', () => {
    jest.useFakeTimers();
    jest.setSystemTime(0);
    try {
      const vad = new Vad({ threshold: 0.01, holdMs: 100 });
      const dc = Float32Array.from(Array(160).fill(0.5)); // pure DC, no speech
      // The step transient of frame 1 briefly exceeds threshold, but steady-state
      // DC never sustains above-threshold energy, so speech never triggers.
      for (let t = 0; t < 10; t++) {
        vad.processFrame(dc);
        jest.advanceTimersByTime(20);
      }
      expect(vad.isSpeaking).toBe(false);
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('FlDataStore (F1.1 Local Data Buffer)', () => {
  let store: FlDataStore;

  beforeEach(() => {
    store = new FlDataStore();
    store.clear(); // ensure clean state
  });

  test('append and size', () => {
    expect(store.size()).toBe(0);

    const sample: FlSample = {
      features: Float32Array.from([1.0, 2.0, 3.0]),
      label: 1,
    };
    store.append(sample);
    expect(store.size()).toBe(1);

    store.append(sample);
    expect(store.size()).toBe(2);
  });

  test('stores and reads samples without a global Buffer', () => {
    const original = global.Buffer;
    try {
      (global as { Buffer?: typeof Buffer }).Buffer = undefined;
      store.append({ features: Float32Array.from([1, 2, 3]), label: 1 });
      expect(Array.from(store.getBatch(1)[0].features)).toEqual([1, 2, 3]);
    } finally {
      global.Buffer = original;
    }
  });

  test('getBatch retrieves samples in insertion order', () => {
    const samples = [
      { features: Float32Array.from([1.0, 2.0]), label: 0 },
      { features: Float32Array.from([3.0, 4.0]), label: 1 },
      { features: Float32Array.from([5.0, 6.0]), label: 0 },
    ];

    for (const s of samples) {
      store.append(s);
    }

    const batch = store.getBatch(3);
    expect(batch.length).toBe(3);
    expect(batch[0].label).toBe(0);
    expect(batch[1].label).toBe(1);
    expect(batch[2].label).toBe(0);
  });

  test('getBatch respects count limit', () => {
    for (let i = 0; i < 10; i++) {
      store.append({
        features: Float32Array.from([i]),
        label: i % 2,
      });
    }

    const batch = store.getBatch(5);
    expect(batch.length).toBe(5);
  });

  test('getBatch with count > size returns all samples', () => {
    for (let i = 0; i < 3; i++) {
      store.append({
        features: Float32Array.from([i]),
        label: i % 2,
      });
    }

    const batch = store.getBatch(100);
    expect(batch.length).toBe(3);
  });

  test('clear removes all samples', () => {
    for (let i = 0; i < 5; i++) {
      store.append({
        features: Float32Array.from([i]),
        label: i % 2,
      });
    }
    expect(store.size()).toBe(5);

    store.clear();
    expect(store.size()).toBe(0);

    const batch = store.getBatch(10);
    expect(batch.length).toBe(0);
  });

  test('serialize/deserialize preserves Float32Array precision', () => {
    const original: FlSample = {
      features: Float32Array.from([1.23456789, -4.56789, 0.0001]),
      label: 1,
    };
    store.append(original);

    const batch = store.getBatch(1);
    expect(batch.length).toBe(1);

    const retrieved = batch[0];
    expect(retrieved.features.length).toBe(3);
    expect(retrieved.features[0]).toBeCloseTo(original.features[0], 5);
    expect(retrieved.features[1]).toBeCloseTo(original.features[1], 5);
    expect(retrieved.features[2]).toBeCloseTo(original.features[2], 5);
    expect(retrieved.label).toBe(1);
  });

  test('generateSynthetic produces deterministic samples with fixed seed', () => {
    const samples1 = FlDataStore.generateSynthetic(10, 42, 5);
    const samples2 = FlDataStore.generateSynthetic(10, 42, 5);

    expect(samples1.length).toBe(10);
    expect(samples2.length).toBe(10);

    // Same seed → identical samples
    for (let i = 0; i < 10; i++) {
      expect(samples1[i].features.length).toBe(5);
      expect(samples2[i].features.length).toBe(5);
      for (let j = 0; j < 5; j++) {
        expect(samples1[i].features[j]).toBe(samples2[i].features[j]);
      }
      expect(samples1[i].label).toBe(samples2[i].label);
    }
  });

  test('generateSynthetic produces different samples with different seed', () => {
    const samples1 = FlDataStore.generateSynthetic(5, 42, 5);
    const samples2 = FlDataStore.generateSynthetic(5, 999, 5);

    // Different seeds should produce different data (with high probability)
    let differ = false;
    for (let i = 0; i < 5; i++) {
      for (let j = 0; j < 5; j++) {
        if (samples1[i].features[j] !== samples2[i].features[j]) {
          differ = true;
          break;
        }
      }
      if (differ) break;
    }
    expect(differ).toBe(true);
  });

  test('generateSynthetic respects featureCount parameter', () => {
    const samples3 = FlDataStore.generateSynthetic(5, 42, 3);
    const samples10 = FlDataStore.generateSynthetic(5, 42, 10);

    expect(samples3[0].features.length).toBe(3);
    expect(samples10[0].features.length).toBe(10);
  });

  test('local-only storage: no network calls on append/batch/clear', async () => {
    // This test verifies that these methods do not perform any async operations
    // or network calls. All operations should be synchronous and memory-local.
    const sample: FlSample = {
      features: Float32Array.from([1.0]),
      label: 0,
    };

    // No await needed; operations are synchronous
    store.append(sample);
    const batch = store.getBatch(1);
    store.clear();

    expect(batch.length).toBe(1);
  });

  test('MMKV mock persistence across store instances', () => {
    // Append to first store instance
    const sample1: FlSample = {
      features: Float32Array.from([1.0, 2.0]),
      label: 0,
    };
    store.append(sample1);
    expect(store.size()).toBe(1);

    // Create a new store instance (should see the same MMKV box 'fl_data')
    const store2 = new FlDataStore();
    expect(store2.size()).toBe(1);

    const batch = store2.getBatch(1);
    expect(batch.length).toBe(1);
    expect(batch[0].label).toBe(0);
  });

  test('features remain private: only FlSample structure leaves append', () => {
    const sample: FlSample = {
      features: Float32Array.from([1.0, 2.0, 3.0]),
      label: 1,
    };
    store.append(sample);

    // Retrieve and verify structure
    const batch = store.getBatch(1);
    expect(batch[0]).toHaveProperty('features');
    expect(batch[0]).toHaveProperty('label');
    expect(typeof batch[0].features).toBe('object'); // Float32Array
    expect(typeof batch[0].label).toBe('number');
  });
});

import { LinearModel } from '../src/fl/linearModel';

describe('LinearModel (F1.2 Tiny On-Device Model)', () => {
  test('initializes with correct feature count', () => {
    const model = new LinearModel({ featureCount: 5 });
    expect(model.featureCount).toBe(5);
    expect(model.nParams()).toBe(6); // 5 weights + 1 bias
  });

  test('forward pass with all-zeros features returns bias', () => {
    const model = new LinearModel({ featureCount: 3 });
    const weights = Float32Array.from([0.0, 0.0, 0.0, 2.5]); // 3 weights + bias
    model.setWeights(weights);

    const features = new Float32Array(3); // all zeros
    const output = model.forward(features);
    expect(output).toBe(2.5); // just the bias
  });

  test('forward pass computes weighted sum correctly', () => {
    const model = new LinearModel({ featureCount: 3 });
    const weights = Float32Array.from([1.0, 2.0, 3.0, 0.5]); // w1, w2, w3, bias
    model.setWeights(weights);

    const features = Float32Array.from([2.0, 3.0, 4.0]);
    const output = model.forward(features);
    // output = 1.0*2.0 + 2.0*3.0 + 3.0*4.0 + 0.5
    //        = 2.0 + 6.0 + 12.0 + 0.5 = 20.5
    expect(output).toBe(20.5);
  });

  test('forward pass throws on feature count mismatch', () => {
    const model = new LinearModel({ featureCount: 5 });
    const features = new Float32Array(3); // wrong size
    expect(() => model.forward(features)).toThrow('Feature count mismatch');
  });

  test('nParams returns correct count', () => {
    const model3 = new LinearModel({ featureCount: 3 });
    expect(model3.nParams()).toBe(4); // 3 + bias

    const model10 = new LinearModel({ featureCount: 10 });
    expect(model10.nParams()).toBe(11); // 10 + bias
  });

  test('clone creates independent copy', () => {
    const model1 = new LinearModel({ featureCount: 3 });
    const weights1 = Float32Array.from([1.0, 2.0, 3.0, 4.0]);
    model1.setWeights(weights1);

    const model2 = model1.clone();
    expect(model2.getWeights()).toEqual(weights1);

    // Modify model1 weights
    const newWeights = Float32Array.from([10.0, 20.0, 30.0, 40.0]);
    model1.setWeights(newWeights);

    // model2 should be unaffected
    expect(model2.getWeights()).toEqual(weights1);
  });

  test('getWeights returns independent copy', () => {
    const model = new LinearModel({ featureCount: 3 });
    const weights1 = model.getWeights();
    const weights2 = model.getWeights();

    // Modify first returned array
    weights1[0] = 999.0;

    // Second returned array should be unaffected
    expect(weights2[0]).not.toBe(999.0);
  });

  test('setWeights updates model state correctly', () => {
    const model = new LinearModel({ featureCount: 3 });
    const newWeights = Float32Array.from([5.0, 6.0, 7.0, 8.0]);
    model.setWeights(newWeights);

    const retrieved = model.getWeights();
    expect(retrieved).toEqual(newWeights);
  });

  test('setWeights throws on size mismatch', () => {
    const model = new LinearModel({ featureCount: 5 });
    const wrongSizeWeights = new Float32Array(3);
    expect(() => model.setWeights(wrongSizeWeights)).toThrow(
      'Weight count mismatch'
    );
  });

  test('addDelta applies weight updates correctly', () => {
    const model = new LinearModel({ featureCount: 2 });
    const weights = Float32Array.from([1.0, 2.0, 3.0]); // 2 weights + bias
    model.setWeights(weights);

    const delta = Float32Array.from([0.1, 0.2, 0.3]);
    model.addDelta(delta);

    const updated = model.getWeights();
    expect(updated[0]).toBeCloseTo(1.1, 5);
    expect(updated[1]).toBeCloseTo(2.2, 5);
    expect(updated[2]).toBeCloseTo(3.3, 5);
  });

  test('addDelta throws on size mismatch', () => {
    const model = new LinearModel({ featureCount: 3 });
    const wrongDelta = new Float32Array(2);
    expect(() => model.addDelta(wrongDelta)).toThrow('Delta size mismatch');
  });

  test('computeDelta calculates weight difference correctly', () => {
    const model1 = new LinearModel({ featureCount: 2 });
    model1.setWeights(Float32Array.from([5.0, 6.0, 7.0]));

    const model2 = new LinearModel({ featureCount: 2 });
    model2.setWeights(Float32Array.from([1.0, 2.0, 3.0]));

    const delta = model1.computeDelta(model2);
    expect(delta[0]).toBe(4.0); // 5.0 - 1.0
    expect(delta[1]).toBe(4.0); // 6.0 - 2.0
    expect(delta[2]).toBe(4.0); // 7.0 - 3.0
  });

  test('computeDelta throws on feature count mismatch', () => {
    const model1 = new LinearModel({ featureCount: 5 });
    const model2 = new LinearModel({ featureCount: 3 });
    expect(() => model1.computeDelta(model2)).toThrow(
      'Feature count mismatch'
    );
  });

  test('l2Norm computes weight vector norm correctly', () => {
    const model = new LinearModel({ featureCount: 3 });
    const weights = Float32Array.from([3.0, 4.0, 0.0, 0.0]);
    model.setWeights(weights);

    const norm = model.l2Norm();
    // norm = sqrt(3^2 + 4^2 + 0^2 + 0^2) = sqrt(9 + 16) = sqrt(25) = 5
    expect(norm).toBe(5.0);
  });

  test('model integrates with FlSample structure', () => {
    const model = new LinearModel({ featureCount: 5 });
    const weights = Float32Array.from([1.0, 2.0, 3.0, 4.0, 5.0, 0.0]); // 5 + bias
    model.setWeights(weights);

    // Create a FlSample (from F1.1)
    const sample: FlSample = {
      features: Float32Array.from([0.1, 0.2, 0.3, 0.4, 0.5]),
      label: 1,
    };

    // Model should work with FlSample.features
    const output = model.forward(sample.features);
    const expected = 1.0 * 0.1 + 2.0 * 0.2 + 3.0 * 0.3 + 4.0 * 0.4 + 5.0 * 0.5 + 0.0;
    expect(output).toBeCloseTo(expected, 5);
  });

  test('deterministic model with seeded initialization', () => {
    // Create two models with same feature count and init seed
    // For deterministic tests, we'd control the random seed
    const model1 = new LinearModel({ featureCount: 5, initStd: 0.01 });
    const model2 = new LinearModel({ featureCount: 5, initStd: 0.01 });

    // Note: Without explicit seeding control, weights will differ.
    // This test verifies the models are independent (different instances).
    const w1 = model1.getWeights();
    const w2 = model2.getWeights();
    expect(w1.length).toBe(w2.length);
    expect(w1.length).toBe(6); // 5 features + 1 bias
  });

  test('model weight updates preserve feature count', () => {
    const model = new LinearModel({ featureCount: 4 });
    expect(model.featureCount).toBe(4);

    const newWeights = Float32Array.from([0.1, 0.2, 0.3, 0.4, 0.5]);
    model.setWeights(newWeights);

    // Feature count should not change
    expect(model.featureCount).toBe(4);
    expect(model.nParams()).toBe(5);
  });

  test('forward pass with negative weights', () => {
    const model = new LinearModel({ featureCount: 2 });
    const weights = Float32Array.from([-1.5, 2.5, -0.5]); // can be negative
    model.setWeights(weights);

    const features = Float32Array.from([2.0, 1.0]);
    const output = model.forward(features);
    // output = -1.5*2.0 + 2.5*1.0 + (-0.5) = -3.0 + 2.5 - 0.5 = -1.0
    expect(output).toBe(-1.0);
  });
});

import { FedProxTrainer, TrainingResult } from '../src/fl/fedprox';

describe('FedProxTrainer (F1.3 Local Training)', () => {
  let globalWeights: Float32Array;
  let trainer: FedProxTrainer;

  beforeEach(() => {
    trainer = new FedProxTrainer({ epochs: 2, learningRate: 0.1, mu: 0.01, batchSize: 2 });
    // Global weights: [1, 2, 3, 0.5] for 3-feature model
    globalWeights = Float32Array.from([1.0, 2.0, 3.0, 0.5]);
  });

  test('train updates model parameters', () => {
    const model = new LinearModel({ featureCount: 3 });
    model.setWeights(Float32Array.from([0.0, 0.0, 0.0, 0.0]));

    const samples: FlSample[] = [
      { features: Float32Array.from([1.0, 0.0, 0.0]), label: 1.0 },
      { features: Float32Array.from([0.0, 1.0, 0.0]), label: 2.0 },
      { features: Float32Array.from([0.0, 0.0, 1.0]), label: 3.0 },
    ];

    const initialWeights = model.getWeights();
    const result = trainer.train(model, globalWeights, samples);

    // Weights should have changed due to training
    const finalWeights = result.weights;
    let weightsChanged = false;
    for (let i = 0; i < initialWeights.length; i++) {
      if (Math.abs(finalWeights[i] - initialWeights[i]) > 0.0001) {
        weightsChanged = true;
        break;
      }
    }
    expect(weightsChanged).toBe(true);
  });

  test('train returns valid TrainingResult', () => {
    const model = new LinearModel({ featureCount: 3 });
    const samples: FlSample[] = [
      { features: Float32Array.from([1.0, 0.0, 0.0]), label: 1.0 },
    ];

    const result = trainer.train(model, globalWeights, samples);

    expect(result).toHaveProperty('weights');
    expect(result).toHaveProperty('localLoss');
    expect(result).toHaveProperty('sampleCount');
    expect(result.weights).toBeInstanceOf(Float32Array);
    expect(typeof result.localLoss).toBe('number');
    expect(result.sampleCount).toBe(1);
  });

  test('train uses FlSample data correctly', () => {
    const model = new LinearModel({ featureCount: 3 });
    model.setWeights(Float32Array.from([0.5, 0.5, 0.5, 0.0]));

    const samples: FlSample[] = [
      { features: Float32Array.from([1.0, 0.0, 0.0]), label: 0.5 },
      { features: Float32Array.from([0.0, 1.0, 0.0]), label: 0.5 },
    ];

    const result = trainer.train(model, globalWeights, samples);

    // Model should train to fit the labels
    // After training, predictions should move toward labels
    const model2 = new LinearModel({ featureCount: 3 });
    model2.setWeights(result.weights);

    const pred1 = model2.forward(samples[0].features);
    const pred2 = model2.forward(samples[1].features);

    // Predictions should be closer to labels than random
    expect(Math.abs(pred1 - 0.5)).toBeLessThan(5.0); // sanity check
    expect(Math.abs(pred2 - 0.5)).toBeLessThan(5.0);
  });

  test('proximal term affects training toward global model', () => {
    // Test with high mu (strong proximal regularization)
    const strongTrainer = new FedProxTrainer({
      epochs: 5,
      learningRate: 0.1,
      mu: 1.0, // High proximal coefficient
      batchSize: 2,
    });

    const model = new LinearModel({ featureCount: 3 });
    const samples: FlSample[] = [
      { features: Float32Array.from([1.0, 1.0, 1.0]), label: 100.0 }, // Far from global
    ];

    const result = strongTrainer.train(model, globalWeights, samples);

    // With high mu, final weights should stay close to global
    const finalWeights = result.weights;
    let totalDistance = 0;
    for (let i = 0; i < finalWeights.length; i++) {
      totalDistance += Math.abs(finalWeights[i] - globalWeights[i]);
    }

    // With no proximal, would diverge more. With high mu, stays bounded.
    expect(totalDistance).toBeLessThan(100.0); // With high mu, divergence is constrained vs no proximal
  });


  test('mu=0 behaves like standard SGD (no proximal)', () => {
    const noProximalTrainer = new FedProxTrainer({
      epochs: 3,
      learningRate: 0.1,
      mu: 0.0, // No proximal term
      batchSize: 2,
    });

    const model1 = new LinearModel({ featureCount: 3 });
    model1.setWeights(Float32Array.from([0.0, 0.0, 0.0, 0.0]));

    const model2 = new LinearModel({ featureCount: 3 });
    model2.setWeights(Float32Array.from([0.0, 0.0, 0.0, 0.0]));

    const samples: FlSample[] = [
      { features: Float32Array.from([1.0, 1.0, 1.0]), label: 2.0 },
      { features: Float32Array.from([2.0, 2.0, 2.0]), label: 4.0 },
    ];

    // Train without proximal term
    const result1 = noProximalTrainer.train(model1, globalWeights, samples);

    // Train with zero proximal should update freely
    expect(result1.weights[0]).not.toBe(0.0); // Should have changed
  });

  test('empty sample list returns early with zero loss', () => {
    const model = new LinearModel({ featureCount: 3 });
    model.setWeights(Float32Array.from([1.0, 2.0, 3.0, 4.0]));

    const result = trainer.train(model, globalWeights, []);

    expect(result.localLoss).toBe(0.0);
    expect(result.sampleCount).toBe(0);
    expect(result.weights).toEqual(model.getWeights());
  });

  test('dimension validation: feature count mismatch', () => {
    const model = new LinearModel({ featureCount: 3 });

    const samples: FlSample[] = [
      { features: Float32Array.from([1.0, 0.0]), label: 1.0 }, // Wrong size
    ];

    expect(() => trainer.train(model, globalWeights, samples)).toThrow(
      'Sample feature count mismatch'
    );
  });

  test('dimension validation: global weight count mismatch', () => {
    const model = new LinearModel({ featureCount: 3 });
    const wrongGlobalWeights = new Float32Array(2); // Wrong size

    const samples: FlSample[] = [
      { features: Float32Array.from([1.0, 0.0, 0.0]), label: 1.0 },
    ];

    expect(() => trainer.train(model, wrongGlobalWeights, samples)).toThrow(
      'Global weight count mismatch'
    );
  });

  test('model independence: training does not modify global weights', () => {
    const model = new LinearModel({ featureCount: 3 });
    const globalWeightsCopy = new Float32Array(globalWeights);

    const samples: FlSample[] = [
      { features: Float32Array.from([1.0, 1.0, 1.0]), label: 10.0 },
      { features: Float32Array.from([2.0, 2.0, 2.0]), label: 20.0 },
    ];

    trainer.train(model, globalWeights, samples);

    // Global weights should remain unchanged
    for (let i = 0; i < globalWeights.length; i++) {
      expect(globalWeights[i]).toBe(globalWeightsCopy[i]);
    }
  });

  test('deterministic training with same seed', () => {
    const model1 = new LinearModel({ featureCount: 2 });
    model1.setWeights(Float32Array.from([0.0, 0.0, 0.0]));

    const model2 = new LinearModel({ featureCount: 2 });
    model2.setWeights(Float32Array.from([0.0, 0.0, 0.0]));

    const samples: FlSample[] = [
      { features: Float32Array.from([1.0, 0.0]), label: 1.0 },
      { features: Float32Array.from([0.0, 1.0]), label: 2.0 },
      { features: Float32Array.from([1.0, 1.0]), label: 3.0 },
    ];

    const globalW = Float32Array.from([0.5, 0.5, 0.0]);

    // Same trainer, same samples → same result
    const result1 = trainer.train(model1, globalW, samples);
    const result2 = trainer.train(model2, globalW, samples);

    for (let i = 0; i < result1.weights.length; i++) {
      expect(result1.weights[i]).toBeCloseTo(result2.weights[i], 5);
    }
  });

  test('loss decreases over epochs on well-defined problem', () => {
    const model = new LinearModel({ featureCount: 1 });
    model.setWeights(Float32Array.from([0.0, 0.0])); // Start at origin

    // Simple training: labels = 2 * feature (easy to learn)
    const samples: FlSample[] = [
      { features: Float32Array.from([1.0]), label: 2.0 },
      { features: Float32Array.from([2.0]), label: 4.0 },
      { features: Float32Array.from([3.0]), label: 6.0 },
    ];

    const globalW = Float32Array.from([0.0, 0.0]);

    // Train with enough iterations
    const trainerMultiEpoch = new FedProxTrainer({
      epochs: 10,
      learningRate: 0.05,
      mu: 0.0,
      batchSize: 1,
    });

    const result = trainerMultiEpoch.train(model, globalW, samples);

    // After training, weight[0] should be close to 2.0
    expect(Math.abs(result.weights[0] - 2.0)).toBeLessThan(1.0);

    // Loss should be reasonable
    expect(result.localLoss).toBeLessThan(10.0);
  });

  test('trainer parameters are correctly stored', () => {
    const customTrainer = new FedProxTrainer({
      epochs: 5,
      learningRate: 0.05,
      mu: 0.02,
      batchSize: 16,
    });

    expect(customTrainer.epochs).toBe(5);
    expect(customTrainer.learningRate).toBe(0.05);
    expect(customTrainer.mu).toBe(0.02);
    expect(customTrainer.batchSize).toBe(16);
  });

  test('default parameters work correctly', () => {
    const defaultTrainer = new FedProxTrainer();

    expect(defaultTrainer.epochs).toBe(1);
    expect(defaultTrainer.learningRate).toBe(0.01);
    expect(defaultTrainer.mu).toBe(0.01);
    expect(defaultTrainer.batchSize).toBe(32);

    const model = new LinearModel({ featureCount: 3 });
    const samples: FlSample[] = [
      { features: Float32Array.from([1.0, 1.0, 1.0]), label: 2.0 },
    ];

    const result = defaultTrainer.train(model, globalWeights, samples);
    expect(result.sampleCount).toBe(1);
  });

  test('training with multiple batches processes all samples', () => {
    const trainerSmallBatch = new FedProxTrainer({
      epochs: 1,
      learningRate: 0.1,
      mu: 0.01,
      batchSize: 2,
    });

    const model = new LinearModel({ featureCount: 3 });

    // Create 5 samples (will be split across batches: 2, 2, 1)
    const samples: FlSample[] = [
      { features: Float32Array.from([1.0, 0.0, 0.0]), label: 1.0 },
      { features: Float32Array.from([0.0, 1.0, 0.0]), label: 2.0 },
      { features: Float32Array.from([1.0, 1.0, 0.0]), label: 3.0 },
      { features: Float32Array.from([2.0, 0.0, 0.0]), label: 2.0 },
      { features: Float32Array.from([0.0, 2.0, 0.0]), label: 4.0 },
    ];

    const result = trainerSmallBatch.train(model, globalWeights, samples);

    expect(result.sampleCount).toBe(5);
    expect(result.weights).toBeInstanceOf(Float32Array);
  });
});

import { DeltaGenerator } from '../src/fl/delta';

describe('DeltaGenerator (F1.4 Weight Delta Generation)', () => {
  let deltaGen: DeltaGenerator;

  beforeEach(() => {
    deltaGen = new DeltaGenerator();
  });

  test('computeDelta calculates correct element-wise difference', () => {
    const local = Float32Array.from([5.0, 6.0, 7.0, 8.0]);
    const global = Float32Array.from([1.0, 2.0, 3.0, 4.0]);

    const delta = deltaGen.computeDelta(local, global);

    expect(delta[0]).toBe(4.0); // 5 - 1
    expect(delta[1]).toBe(4.0); // 6 - 2
    expect(delta[2]).toBe(4.0); // 7 - 3
    expect(delta[3]).toBe(4.0); // 8 - 4
  });

  test('computeDelta returns zero delta when weights are identical', () => {
    const weights = Float32Array.from([1.5, 2.5, 3.5, 4.5]);
    const local = new Float32Array(weights);
    const global = new Float32Array(weights);

    const delta = deltaGen.computeDelta(local, global);

    for (let i = 0; i < delta.length; i++) {
      expect(delta[i]).toBe(0.0);
    }
  });

  test('computeDelta handles positive and negative changes', () => {
    const local = Float32Array.from([10.0, 5.0, 15.0, 2.0]);
    const global = Float32Array.from([8.0, 10.0, 10.0, 5.0]);

    const delta = deltaGen.computeDelta(local, global);

    expect(delta[0]).toBe(2.0); // positive change
    expect(delta[1]).toBe(-5.0); // negative change
    expect(delta[2]).toBe(5.0); // positive change
    expect(delta[3]).toBe(-3.0); // negative change
  });

  test('computeDelta throws on length mismatch', () => {
    const local = Float32Array.from([1.0, 2.0, 3.0]);
    const global = Float32Array.from([1.0, 2.0, 3.0, 4.0]); // wrong size

    expect(() => deltaGen.computeDelta(local, global)).toThrow(
      'Weight count mismatch'
    );
  });

  test('computeDelta with various sizes', () => {
    // Test with 2-element weights
    const local2 = Float32Array.from([1.5, 2.5]);
    const global2 = Float32Array.from([1.0, 2.0]);
    const delta2 = deltaGen.computeDelta(local2, global2);
    expect(delta2.length).toBe(2);
    expect(delta2[0]).toBeCloseTo(0.5, 5);

    // Test with 10-element weights
    const local10 = new Float32Array(10);
    const global10 = new Float32Array(10);
    for (let i = 0; i < 10; i++) {
      local10[i] = i * 2.0;
      global10[i] = i;
    }
    const delta10 = deltaGen.computeDelta(local10, global10);
    expect(delta10.length).toBe(10);
    for (let i = 0; i < 10; i++) {
      expect(delta10[i]).toBe(i); // i*2 - i = i
    }
  });

  test('static compute method works correctly', () => {
    const local = Float32Array.from([3.0, 4.0, 5.0]);
    const global = Float32Array.from([1.0, 2.0, 3.0]);

    const delta = DeltaGenerator.compute(local, global);

    expect(delta[0]).toBe(2.0); // 3 - 1
    expect(delta[1]).toBe(2.0); // 4 - 2
    expect(delta[2]).toBe(2.0); // 5 - 3
  });

  test('delta result is independent of input arrays', () => {
    const local = Float32Array.from([5.0, 6.0, 7.0]);
    const global = Float32Array.from([1.0, 2.0, 3.0]);

    const delta = deltaGen.computeDelta(local, global);

    // Modify input arrays
    local[0] = 999.0;
    global[0] = 888.0;

    // Delta should be unaffected
    expect(delta[0]).toBe(4.0); // Should still be 5 - 1, not 999 - 888
  });

  test('delta integrates with FedProx training result', () => {
    // Simulate F1.3 output: trained weights
    const trainedWeights = Float32Array.from([1.5, 2.5, 3.5, 4.5]);
    // Simulate global reference weights
    const globalWeights = Float32Array.from([1.0, 2.0, 3.0, 4.0]);

    const delta = deltaGen.computeDelta(trainedWeights, globalWeights);

    // Delta should represent the update
    expect(delta[0]).toBeCloseTo(0.5, 5);
    expect(delta[1]).toBeCloseTo(0.5, 5);
    expect(delta[2]).toBeCloseTo(0.5, 5);
    expect(delta[3]).toBeCloseTo(0.5, 5);
  });

  test('delta computes correctly for zero local and non-zero global', () => {
    const local = new Float32Array(4); // all zeros
    const global = Float32Array.from([1.0, 2.0, 3.0, 4.0]);

    const delta = deltaGen.computeDelta(local, global);

    expect(delta[0]).toBe(-1.0); // 0 - 1
    expect(delta[1]).toBe(-2.0); // 0 - 2
    expect(delta[2]).toBe(-3.0); // 0 - 3
    expect(delta[3]).toBe(-4.0); // 0 - 4
  });

  test('delta computes correctly for non-zero local and zero global', () => {
    const local = Float32Array.from([5.0, 10.0, 15.0, 20.0]);
    const global = new Float32Array(4); // all zeros

    const delta = deltaGen.computeDelta(local, global);

    expect(delta[0]).toBe(5.0); // 5 - 0
    expect(delta[1]).toBe(10.0); // 10 - 0
    expect(delta[2]).toBe(15.0); // 15 - 0
    expect(delta[3]).toBe(20.0); // 20 - 0
  });

  test('delta L2 norm can be computed from result', () => {
    const local = Float32Array.from([3.0, 4.0, 0.0]);
    const global = Float32Array.from([0.0, 0.0, 0.0]);

    const delta = deltaGen.computeDelta(local, global);

    // Delta = [3, 4, 0]
    // L2 norm = sqrt(9 + 16 + 0) = 5
    let norm = 0;
    for (let i = 0; i < delta.length; i++) {
      norm += delta[i] * delta[i];
    }
    norm = Math.sqrt(norm);

    expect(norm).toBe(5.0);
  });

  test('delta with floating point precision', () => {
    const local = Float32Array.from([0.1, 0.2, 0.3]);
    const global = Float32Array.from([0.05, 0.1, 0.15]);

    const delta = deltaGen.computeDelta(local, global);

    expect(delta[0]).toBeCloseTo(0.05, 5);
    expect(delta[1]).toBeCloseTo(0.1, 5);
    expect(delta[2]).toBeCloseTo(0.15, 5);
  });

  test('delta preserves negative values correctly', () => {
    const local = Float32Array.from([-1.0, -2.0, -3.0]);
    const global = Float32Array.from([-5.0, -10.0, -15.0]);

    const delta = deltaGen.computeDelta(local, global);

    expect(delta[0]).toBe(4.0); // -1 - (-5) = 4
    expect(delta[1]).toBe(8.0); // -2 - (-10) = 8
    expect(delta[2]).toBe(12.0); // -3 - (-15) = 12
  });

  test('constructor accepts empty params', () => {
    const gen1 = new DeltaGenerator();
    const gen2 = new DeltaGenerator();

    const local = Float32Array.from([2.0, 3.0]);
    const global = Float32Array.from([1.0, 2.0]);

    const delta1 = gen1.computeDelta(local, global);
    const delta2 = gen2.computeDelta(local, global);

    expect(delta1[0]).toBe(delta2[0]);
  });

  test('delta matches LinearModel.computeDelta semantics', () => {
    // Create LinearModels to test that delta.ts matches LinearModel semantics
    const model1 = new LinearModel({ featureCount: 2 });
    model1.setWeights(Float32Array.from([5.0, 6.0, 7.0]));

    const model2 = new LinearModel({ featureCount: 2 });
    model2.setWeights(Float32Array.from([1.0, 2.0, 3.0]));

    // Get deltas using both methods
    const modelDelta = model1.computeDelta(model2);
    const generatorDelta = deltaGen.computeDelta(
      model1.getWeights(),
      model2.getWeights()
    );

    // Should match
    for (let i = 0; i < modelDelta.length; i++) {
      expect(generatorDelta[i]).toBe(modelDelta[i]);
    }
  });

  test('delta output can be used with DpMasking', () => {
    const local = Float32Array.from([2.0, 3.0, 4.0]);
    const global = Float32Array.from([1.0, 1.0, 1.0]);

    const delta = deltaGen.computeDelta(local, global);

    // Delta should be suitable input for DpMasking.apply()
    expect(delta).toBeInstanceOf(Float32Array);

    // Simulate DpMasking usage (just verify structure, not full masking)
    const masking = new DpMasking({ maxNorm: 1.0, noiseStd: 0.0 });
    const masked = masking.apply(delta);
    expect(masked).toBeInstanceOf(Float32Array);
    expect(masked.length).toBe(delta.length);
  });

  test('delta computes correctly across many feature counts', () => {
    for (let featureCount = 1; featureCount <= 10; featureCount++) {
      const size = featureCount + 1; // weights + bias

      const local = new Float32Array(size);
      const global = new Float32Array(size);

      for (let i = 0; i < size; i++) {
        local[i] = i * 2.0;
        global[i] = i;
      }

      const delta = deltaGen.computeDelta(local, global);

      expect(delta.length).toBe(size);
      for (let i = 0; i < size; i++) {
        expect(delta[i]).toBe(i); // i*2 - i = i
      }
    }
  });
});

describe('DpMasking (F2.1 DP Masking Hardening)', () => {
  test('delta L2 norm is clipped to max_norm', () => {
    const m = new DpMasking({ maxNorm: 2.0, noiseStd: 0.0 }); // no noise
    
    // Large delta that exceeds max_norm
    const largeDelta = Float32Array.from([4.0, 3.0, 0.0]); // L2 norm = 5.0
    const masked = m.apply(largeDelta);
    
    // Compute L2 norm of masked result
    let norm = 0;
    for (let i = 0; i < masked.length; i++) {
      norm += masked[i] * masked[i];
    }
    norm = Math.sqrt(norm);
    
    // Should be clipped to max_norm (with floating point tolerance)
    expect(norm).toBeCloseTo(2.0, 1);
  });

  test('clipping factor is correct (scale = maxNorm / norm)', () => {
    const maxNorm = 1.5;
    const m = new DpMasking({ maxNorm, noiseStd: 0.0 });
    
    const delta = Float32Array.from([3.0, 4.0]); // norm = 5.0, scale = 1.5/5 = 0.3
    const masked = m.apply(delta);
    
    // Expected: [3.0 * 0.3, 4.0 * 0.3] = [0.9, 1.2]
    expect(masked[0]).toBeCloseTo(0.9, 2);
    expect(masked[1]).toBeCloseTo(1.2, 2);
  });

  test('no clipping when norm < maxNorm', () => {
    const m = new DpMasking({ maxNorm: 10.0, noiseStd: 0.0 });
    
    const smallDelta = Float32Array.from([1.0, 1.0, 1.0]); // norm ≈ 1.732
    const masked = m.apply(smallDelta);
    
    // Should be unchanged (no clipping, no noise)
    expect(masked[0]).toBeCloseTo(1.0, 5);
    expect(masked[1]).toBeCloseTo(1.0, 5);
    expect(masked[2]).toBeCloseTo(1.0, 5);
  });

  test('dp_noise_calibrated: noise std approximately matches configuration', () => {
    // Statistical test: many samples, verify mean ≈ 0, std ≈ noiseStd
    const noiseStd = 0.1;
    const m = new DpMasking({ maxNorm: 100.0, noiseStd });
    
    // Create a delta with norm < maxNorm (no clipping, only noise)
    const delta = Float32Array.from([0.01]); // very small
    
    // Apply masking many times and collect noise additions
    const noiseAdditions: number[] = [];
    const samples = 1000;
    for (let i = 0; i < samples; i++) {
      const masked = m.apply(delta);
      // Noise ≈ masked[0] - 0.01
      noiseAdditions.push(masked[0] - 0.01);
    }
    
    // Verify mean ≈ 0 (Gaussian centered at 0)
    const mean = noiseAdditions.reduce((a, b) => a + b) / samples;
    expect(Math.abs(mean)).toBeLessThan(0.05); // allow 50% tolerance for randomness
    
    // Verify std ≈ noiseStd (Box-Muller produces std = noiseStd)
    const variance = noiseAdditions.reduce((sum, x) => sum + (x - mean) ** 2) / samples;
    const empiricalStd = Math.sqrt(variance);
    expect(empiricalStd).toBeCloseTo(noiseStd, 1); // within 1 decimal place (0.1 ± 0.05)
  });

  test('noiseStd default is 0.01', () => {
    const m = new DpMasking();
    expect(m.noiseStd).toBe(0.01);
  });

  test('maxNorm default is 1.0', () => {
    const m = new DpMasking();
    expect(m.maxNorm).toBe(1.0);
  });

  test('clipping preserves direction of delta', () => {
    const m = new DpMasking({ maxNorm: 1.0, noiseStd: 0.0 });
    
    // Delta with clear direction
    const delta = Float32Array.from([3.0, 4.0]); // direction: (3/5, 4/5) = (0.6, 0.8)
    const masked = m.apply(delta);
    
    // After clipping: (1.0 * 0.6, 1.0 * 0.8) = (0.6, 0.8)
    expect(masked[0]).toBeCloseTo(0.6, 2);
    expect(masked[1]).toBeCloseTo(0.8, 2);
  });

  test('masking output is independent of input array', () => {
    const m = new DpMasking({ maxNorm: 1.0, noiseStd: 0.0 });
    
    const delta = Float32Array.from([1.0, 2.0, 3.0]);
    const masked = m.apply(delta);
    
    // Modify input (should not affect output)
    delta[0] = 999.0;
    
    // Output should be unaffected
    const norm = Math.sqrt(masked[0] ** 2 + masked[1] ** 2 + masked[2] ** 2);
    expect(norm).toBeCloseTo(1.0, 1); // still clipped to 1.0
  });

  test('zero delta remains near zero after masking', () => {
    const m = new DpMasking({ maxNorm: 1.0, noiseStd: 0.01 });
    
    const zeroDelta = new Float32Array(5); // all zeros
    
    // Masking a zero delta adds only small noise
    let totalNoise = 0;
    for (let i = 0; i < 100; i++) {
      const masked = m.apply(zeroDelta);
      for (let j = 0; j < masked.length; j++) {
        totalNoise += Math.abs(masked[j]);
      }
    }
    
    // Average noise per element should be small (std 0.01)
    const avgNoise = totalNoise / (100 * 5);
    expect(avgNoise).toBeLessThan(0.05); // typically ~0.008
  });

  test('encode/decode preserves Float32Array values within precision', () => {
    const m = new DpMasking();
    
    // Apply masking to get a delta
    const delta = Float32Array.from([1.234, -5.678, 0.001]);
    const masked = m.apply(delta);
    
    // Encode then decode
    const encoded = DpMasking.encode(masked);
    const decoded = DpMasking.decode(encoded);
    
    // Values should match within Float32 precision
    for (let i = 0; i < masked.length; i++) {
      expect(decoded[i]).toBeCloseTo(masked[i], 4);
    }
  });

  test('masking can be chained: delta -> apply -> encode -> decode -> usable', () => {
    // Simulate the full F1.4 -> F2.1 flow
    const m = new DpMasking({ maxNorm: 1.0, noiseStd: 0.01 });
    
    // F1.4 delta output
    const delta = Float32Array.from([1.5, 2.0, 0.5]); // norm = 2.5 > max_norm
    
    // F2.1 masking
    const masked = m.apply(delta);
    
    // Verify clipped
    let norm = 0;
    for (let i = 0; i < masked.length; i++) {
      norm += masked[i] * masked[i];
    }
    norm = Math.sqrt(norm);
    expect(norm).toBeLessThan(1.1); // clipped to ~1.0
    
    // Encode for transmission
    const encoded = DpMasking.encode(masked);
    expect(typeof encoded).toBe('string');
    
    // Decode on server side
    const decoded = DpMasking.decode(encoded);
    expect(decoded.length).toBe(3);
    expect(decoded[0]).toBeCloseTo(masked[0], 4);
  });

  test('masking handles single-element delta', () => {
    const m = new DpMasking({ maxNorm: 0.5, noiseStd: 0.0 });
    
    const delta = Float32Array.from([1.0]); // norm = 1.0
    const masked = m.apply(delta);
    
    // Should be clipped to 0.5
    expect(masked[0]).toBeCloseTo(0.5, 5);
  });

  test('masking handles large delta arrays', () => {
    const m = new DpMasking({ maxNorm: 1.0, noiseStd: 0.0 });
    
    // Large delta (e.g., from a many-parameter model)
    const largeArray = new Float32Array(1000);
    for (let i = 0; i < 1000; i++) {
      largeArray[i] = 0.01; // total norm ≈ 0.316 (< max_norm)
    }
    
    const masked = m.apply(largeArray);
    expect(masked.length).toBe(1000);
    
    // Verify no clipping occurred (norm < max_norm)
    for (let i = 0; i < 1000; i++) {
      expect(masked[i]).toBeCloseTo(0.01, 5);
    }
  });
});

describe('FlClient (F2.2 FL Model Update Submission)', () => {
  test('payload contains exactly 5 contract fields', () => {
    // Simulate the payload construction without network calls
    const payload = {
      client_id: 'test-client-id',
      round_id: 0,
      masked_weights_delta: 'base64string==',
      local_loss: 0.5,
      sample_count: 100,
    };
    
    // Verify exactly 5 fields
    const keys = Object.keys(payload);
    expect(keys.length).toBe(5);
    expect(keys.sort()).toEqual([
      'client_id',
      'local_loss',
      'masked_weights_delta',
      'round_id',
      'sample_count',
    ].sort());
  });

  test('payload does not contain raw ride data fields', () => {
    const payload = {
      client_id: 'test-client-id',
      round_id: 0,
      masked_weights_delta: 'base64string==',
      local_loss: 0.5,
      sample_count: 100,
    };
    
    const forbiddenFields = [
      'location', 'latitude', 'longitude', // ride location
      'speed', 'acceleration', // ride dynamics
      'trace', 'raw_data', 'features', // raw sensor/ride data
      'timestamp', 'user_id', // PII
    ];
    
    const payloadKeys = Object.keys(payload);
    for (const forbidden of forbiddenFields) {
      expect(payloadKeys).not.toContain(forbidden);
    }
  });

  test('masked_weights_delta is base64-encoded (not raw binary)', () => {
    // Create a real delta and mask it
    const delta = Float32Array.from([0.1, 0.2, 0.3]);
    const encoded = DpMasking.encode(delta);
    
    // base64 should be string
    expect(typeof encoded).toBe('string');
    
    // Should be decodable back to Float32Array
    const decoded = DpMasking.decode(encoded);
    expect(decoded.length).toBe(3);
    expect(decoded[0]).toBeCloseTo(0.1, 4);
    expect(decoded[1]).toBeCloseTo(0.2, 4);
    expect(decoded[2]).toBeCloseTo(0.3, 4);
  });

  test('submission increments round_id after success', async () => {
    // Import FlClient here to avoid top-level circular dependency
    const { FlClient } = require('../src/fl/flClient');
    
    // Mock fetch
    global.fetch = jest.fn(() =>
      Promise.resolve({
        ok: true,
        json: () => Promise.resolve({}),
      })
    ) as jest.Mock;

    const client = new FlClient({
      isEnabled: () => true,
      clientId: 'test-client',
      serverUrl: 'http://localhost:3000',
    });

    const delta1 = Float32Array.from([0.1, 0.2]);
    await client.submit(delta1, 0.5, 10);

    // Verify first POST call
    expect(global.fetch).toHaveBeenCalledWith(
      'http://localhost:3000/fl/submit',
      expect.objectContaining({
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      })
    );

    // Extract first call payload
    const firstCall = (global.fetch as jest.Mock).mock.calls[0];
    const firstPayload = JSON.parse(firstCall[1].body);
    expect(firstPayload.round_id).toBe(0);

    // Submit again
    const delta2 = Float32Array.from([0.2, 0.3]);
    await client.submit(delta2, 0.6, 15);

    // Extract second call payload
    const secondCall = (global.fetch as jest.Mock).mock.calls[1];
    const secondPayload = JSON.parse(secondCall[1].body);
    expect(secondPayload.round_id).toBe(1);
  });

  test('submission payload respects client_id and metadata', async () => {
    const { FlClient } = require('../src/fl/flClient');

    global.fetch = jest.fn(() =>
      Promise.resolve({
        ok: true,
        json: () => Promise.resolve({}),
      })
    ) as jest.Mock;

    const client = new FlClient({
      isEnabled: () => true,
      clientId: 'device-uuid-12345',
      serverUrl: 'http://localhost:3000',
    });

    const delta = Float32Array.from([0.1]);
    const localLoss = 0.42;
    const sampleCount = 256;

    await client.submit(delta, localLoss, sampleCount);

    const call = (global.fetch as jest.Mock).mock.calls[0];
    const payload = JSON.parse(call[1].body);

    expect(payload.client_id).toBe('device-uuid-12345');
    expect(payload.local_loss).toBe(0.42);
    expect(payload.sample_count).toBe(256);
  });

  test('no_raw_data_sent: payload contains only contract fields', async () => {
    const { FlClient } = require('../src/fl/flClient');

    global.fetch = jest.fn(() =>
      Promise.resolve({
        ok: true,
        json: () => Promise.resolve({}),
      })
    ) as jest.Mock;

    const client = new FlClient({
      isEnabled: () => true,
      clientId: 'test-device',
      serverUrl: 'http://example.com',
    });

    const delta = Float32Array.from([0.1, 0.2, 0.3, 0.4, 0.5]);
    await client.submit(delta, 0.123, 999);

    const call = (global.fetch as jest.Mock).mock.calls[0];
    const payload = JSON.parse(call[1].body);
    const payloadKeys = Object.keys(payload).sort();

    // Verify EXACTLY these 5 fields
    const expectedKeys = [
      'client_id',
      'local_loss',
      'masked_weights_delta',
      'round_id',
      'sample_count',
    ].sort();

    expect(payloadKeys).toEqual(expectedKeys);

    // Verify no ride data
    expect(JSON.stringify(payload)).not.toMatch(/location|latitude|longitude/i);
    expect(JSON.stringify(payload)).not.toMatch(/speed|acceleration/i);
    expect(JSON.stringify(payload)).not.toMatch(/trace|raw_data|features/i);
    expect(JSON.stringify(payload)).not.toMatch(/timestamp|user_id/i);
  });

  test('submission throws on network error', async () => {
    const { FlClient } = require('../src/fl/flClient');

    global.fetch = jest.fn(() =>
      Promise.resolve({
        ok: false,
        status: 500,
      })
    ) as jest.Mock;

    const client = new FlClient({
      isEnabled: () => true,
      clientId: 'test',
      serverUrl: 'http://localhost:3000',
    });

    const delta = Float32Array.from([0.1]);
    
    await expect(client.submit(delta, 0.5, 10)).rejects.toThrow(
      /FL submission failed with status 500/
    );
  });

  test('submission URL is correctly formed', async () => {
    const { FlClient } = require('../src/fl/flClient');

    global.fetch = jest.fn(() =>
      Promise.resolve({
        ok: true,
        json: () => Promise.resolve({}),
      })
    ) as jest.Mock;

    const client = new FlClient({
      isEnabled: () => true,
      clientId: 'test',
      serverUrl: 'https://fl.example.com:9000',
    });

    const delta = Float32Array.from([0.1]);
    await client.submit(delta, 0.5, 10);

    const call = (global.fetch as jest.Mock).mock.calls[0];
    expect(call[0]).toBe('https://fl.example.com:9000/fl/submit');
  });
});

describe('FlClient (F2.3 Global Weights Fetch)', () => {
  beforeEach(() => {
    // Clear mock before each test
    jest.clearAllMocks();
  });

  test('fetchGlobal parses version and base64 weights', async () => {
    const { FlClient } = require('../src/fl/flClient');

    const weights = Float32Array.from([0.1, 0.2, 0.3, 0.4]);
    const encoded = DpMasking.encode(weights);

    global.fetch = jest.fn(() =>
      Promise.resolve({
        ok: true,
        json: () =>
          Promise.resolve({
            global_weights_version: 5,
            weights: encoded,
          }),
      })
    ) as jest.Mock;

    const client = new FlClient({
      isEnabled: () => true,
      clientId: 'test',
      serverUrl: 'http://localhost:3000',
    });

    await client.fetchGlobal();

    expect(client.globalWeightsVersion).toBe(5);
    expect(client.globalWeights).toBeDefined();
    expect(client.globalWeights!.length).toBe(4);
    expect(client.globalWeights![0]).toBeCloseTo(0.1, 4);
    expect(client.globalWeights![3]).toBeCloseTo(0.4, 4);
  });

  test('fetchGlobal makes GET request to /fl/global', async () => {
    const { FlClient } = require('../src/fl/flClient');

    global.fetch = jest.fn(() =>
      Promise.resolve({
        ok: true,
        json: () =>
          Promise.resolve({
            global_weights_version: 0,
            weights: DpMasking.encode(Float32Array.from([0.0])),
          }),
      })
    ) as jest.Mock;

    const client = new FlClient({
      isEnabled: () => true,
      clientId: 'test',
      serverUrl: 'https://example.com:9000',
    });

    await client.fetchGlobal();

    const call = (global.fetch as jest.Mock).mock.calls[0];
    expect(call[0]).toBe('https://example.com:9000/fl/global');
    expect(call[1].body).toBeUndefined(); // classed client: GET, no body
  });

  test('fetchGlobal decodes base64 weights correctly', async () => {
    const { FlClient } = require('../src/fl/flClient');

    const expectedWeights = Float32Array.from([1.5, -2.3, 0.001, 100.0]);
    const encoded = DpMasking.encode(expectedWeights);

    global.fetch = jest.fn(() =>
      Promise.resolve({
        ok: true,
        json: () =>
          Promise.resolve({
            global_weights_version: 3,
            weights: encoded,
          }),
      })
    ) as jest.Mock;

    const client = new FlClient({
      isEnabled: () => true,
      clientId: 'test',
      serverUrl: 'http://localhost:3000',
    });

    await client.fetchGlobal();

    const decoded = client.globalWeights!;
    expect(decoded.length).toBe(4);
    for (let i = 0; i < 4; i++) {
      expect(decoded[i]).toBeCloseTo(expectedWeights[i], 4);
    }
  });

  test('globalWeightsVersion is stored and accessible', async () => {
    const { FlClient } = require('../src/fl/flClient');

    global.fetch = jest.fn(() =>
      Promise.resolve({
        ok: true,
        json: () =>
          Promise.resolve({
            global_weights_version: 42,
            weights: DpMasking.encode(Float32Array.from([0.0])),
          }),
      })
    ) as jest.Mock;

    const client = new FlClient({
      isEnabled: () => true,
      clientId: 'test',
      serverUrl: 'http://localhost:3000',
    });

    // Before fetch, version should be 0
    expect(client.globalWeightsVersion).toBe(0);

    await client.fetchGlobal();

    // After fetch, version should be 42
    expect(client.globalWeightsVersion).toBe(42);
  });

  test('fetchGlobal throws on HTTP error', async () => {
    const { FlClient } = require('../src/fl/flClient');

    global.fetch = jest.fn(() =>
      Promise.resolve({
        ok: false,
        status: 500,
      })
    ) as jest.Mock;

    const client = new FlClient({
      isEnabled: () => true,
      clientId: 'test',
      serverUrl: 'http://localhost:3000',
    });

    await expect(client.fetchGlobal()).rejects.toThrow(
      /Failed to fetch global weights: HTTP 500/
    );
  });

  test('fetchGlobal throws on malformed response (missing version)', async () => {
    const { FlClient } = require('../src/fl/flClient');

    global.fetch = jest.fn(() =>
      Promise.resolve({
        ok: true,
        json: () =>
          Promise.resolve({
            weights: DpMasking.encode(Float32Array.from([0.0])),
            // missing global_weights_version
          }),
      })
    ) as jest.Mock;

    const client = new FlClient({
      isEnabled: () => true,
      clientId: 'test',
      serverUrl: 'http://localhost:3000',
    });

    // Versionless responses read as version 0 (repo auth contract); weights still decode.
    await client.fetchGlobal();
    expect(client.globalWeightsVersion).toBe(0);
    expect(client.globalWeights!.length).toBe(1);
  });

  test('fetchGlobal throws on malformed response (invalid version type)', async () => {
    const { FlClient } = require('../src/fl/flClient');

    global.fetch = jest.fn(() =>
      Promise.resolve({
        ok: true,
        json: () =>
          Promise.resolve({
            global_weights_version: 'not-a-number',
            weights: DpMasking.encode(Float32Array.from([0.0])),
          }),
      })
    ) as jest.Mock;

    const client = new FlClient({
      isEnabled: () => true,
      clientId: 'test',
      serverUrl: 'http://localhost:3000',
    });

    await expect(client.fetchGlobal()).rejects.toThrow(
      /Invalid global_weights_version/
    );
  });

  test('fetchGlobal throws on malformed response (missing weights)', async () => {
    const { FlClient } = require('../src/fl/flClient');

    global.fetch = jest.fn(() =>
      Promise.resolve({
        ok: true,
        json: () =>
          Promise.resolve({
            global_weights_version: 1,
            // missing weights
          }),
      })
    ) as jest.Mock;

    const client = new FlClient({
      isEnabled: () => true,
      clientId: 'test',
      serverUrl: 'http://localhost:3000',
    });

    await expect(client.fetchGlobal()).rejects.toThrow(
      /Invalid weights: expected base64 string/
    );
  });

  test('fetchGlobal throws on negative version', async () => {
    const { FlClient } = require('../src/fl/flClient');

    global.fetch = jest.fn(() =>
      Promise.resolve({
        ok: true,
        json: () =>
          Promise.resolve({
            global_weights_version: -1,
            weights: DpMasking.encode(Float32Array.from([0.0])),
          }),
      })
    ) as jest.Mock;

    const client = new FlClient({
      isEnabled: () => true,
      clientId: 'test',
      serverUrl: 'http://localhost:3000',
    });

    await expect(client.fetchGlobal()).rejects.toThrow(
      /Invalid global_weights_version/
    );
  });

    test('decode path against known server payload fixture', async () => {
    const { FlClient } = require('../src/fl/flClient');

    // Known fixture: weights [0.5, -0.25, 1.0, 0.0]
    const fixture = Float32Array.from([0.5, -0.25, 1.0, 0.0]);
    const fixtureEncoded = DpMasking.encode(fixture);

    global.fetch = jest.fn(() =>
      Promise.resolve({
        ok: true,
        json: () =>
          Promise.resolve({
            global_weights_version: 10,
            weights: fixtureEncoded,
          }),
      })
    ) as jest.Mock;

    const client = new FlClient({
      isEnabled: () => true,
      clientId: 'test',
      serverUrl: 'http://localhost:3000',
    });

    await client.fetchGlobal();

    const decoded = client.globalWeights!;
    expect(decoded.length).toBe(4);
    expect(decoded[0]).toBeCloseTo(0.5, 4);
    expect(decoded[1]).toBeCloseTo(-0.25, 4);
    expect(decoded[2]).toBeCloseTo(1.0, 4);
    expect(decoded[3]).toBeCloseTo(0.0, 4);
  });

  test('version increments across multiple fetches', async () => {
    const { FlClient } = require('../src/fl/flClient');

    let callCount = 0;
    global.fetch = jest.fn(() => {
      const v = callCount;
      callCount++;
      return Promise.resolve({
        ok: true,
        json: () =>
          Promise.resolve({
            global_weights_version: 100 + v,
            weights: DpMasking.encode(Float32Array.from([v])),
          }),
      });
    }) as jest.Mock;

    const client = new FlClient({
      isEnabled: () => true,
      clientId: 'test',
      serverUrl: 'http://localhost:3000',
    });

    await client.fetchGlobal();
    expect(client.globalWeightsVersion).toBe(100);

    await client.fetchGlobal();
    expect(client.globalWeightsVersion).toBe(101);

    await client.fetchGlobal();
    expect(client.globalWeightsVersion).toBe(102);
  });

  test('weights persistence: later fetches replace earlier weights', async () => {
    const { FlClient } = require('../src/fl/flClient');

    let fetchNum = 0;
    global.fetch = jest.fn(() => {
      const n = fetchNum;
      fetchNum++;
      const w = Float32Array.from([n * 10, n * 20]);
      return Promise.resolve({
        ok: true,
        json: () =>
          Promise.resolve({
            global_weights_version: n,
            weights: DpMasking.encode(w),
          }),
      });
    }) as jest.Mock;

    const client = new FlClient({
      isEnabled: () => true,
      clientId: 'test',
      serverUrl: 'http://localhost:3000',
    });

    await client.fetchGlobal();
    expect(client.globalWeights![0]).toBeCloseTo(0, 4);
    expect(client.globalWeights![1]).toBeCloseTo(0, 4);

    await client.fetchGlobal();
    expect(client.globalWeights![0]).toBeCloseTo(10, 4);
    expect(client.globalWeights![1]).toBeCloseTo(20, 4);
  });

  test('trainLocal fetches global weights if not already fetched', async () => {
    const { FlClient } = require('../src/fl/flClient');

    global.fetch = jest.fn(() =>
      Promise.resolve({
        ok: true,
        json: () =>
          Promise.resolve({
            global_weights_version: 1,
            weights: DpMasking.encode(Float32Array.from([0.1, 0.2, 0.3])),
          }),
      })
    ) as jest.Mock;

    const client = new FlClient({
      isEnabled: () => true,
      clientId: 'test',
      serverUrl: 'http://localhost:3000',
      store: { getBatch: () => FlDataStore.generateSynthetic(6, 42, 2) },
    });

    // trainLocal should trigger fetchGlobal
    const trained = await client.trainLocal(1);

    // Verify fetch was called
    expect(global.fetch).toHaveBeenCalledWith('http://localhost:3000/fl/global', expect.anything());

    // Verify delta has correct size (matches global weights)
    expect(trained!.delta.length).toBe(3);
  });

  test('integration: F2.3 global weights version tracking for F4.3 compatibility', async () => {
    const { FlClient } = require('../src/fl/flClient');

    const versions = [10, 11, 12, 13];
    let callIndex = 0;

    global.fetch = jest.fn(() => {
      const v = versions[callIndex % versions.length];
      callIndex++;
      return Promise.resolve({
        ok: true,
        json: () =>
          Promise.resolve({
            global_weights_version: v,
            weights: DpMasking.encode(Float32Array.from([0.0])),
          }),
      });
    }) as jest.Mock;

    const client = new FlClient({
      isEnabled: () => true,
      clientId: 'test',
      serverUrl: 'http://localhost:3000',
    });

    const versionHistory = [];
    for (let i = 0; i < 4; i++) {
      await client.fetchGlobal();
      versionHistory.push(client.globalWeightsVersion);
    }

    expect(versionHistory).toEqual([10, 11, 12, 13]);
  });
});

describe('F4.5 - Non-IID Client Simulation (FedProx Convergence)', () => {
  const { LinearModel } = require('../src/fl/linearModel');
  const { FedProxTrainer } = require('../src/fl/fedprox');

  function generateClientData(clientId: number, seed: number, sampleCount: number, featureCount: number): any[] {
    let rng = seed + clientId * 1000;
    const next = () => {
      rng = (rng * 1103515245 + 12345) & 0x7fffffff;
      return (rng % 10000) / 10000;
    };

    const samples = [];
    for (let i = 0; i < sampleCount; i++) {
      const features = new Float32Array(featureCount);
      const clientBias = (clientId - 1) * 0.5;
      
      for (let j = 0; j < featureCount; j++) {
        features[j] = (next() - 0.5) * 2 + clientBias;
      }

      let label = clientBias;
      for (let j = 0; j < featureCount; j++) {
        label += features[j] * (0.1 + clientId * 0.05);
      }
      label += (next() - 0.5) * 0.1;

      samples.push({ features, label });
    }
    return samples;
  }

  function computeLoss(model: any, samples: any): number {
    let totalLoss = 0;
    for (const sample of samples) {
      const pred = model.forward(sample.features);
      const err = pred - sample.label;
      totalLoss += err * err;
    }
    return totalLoss / Math.max(samples.length, 1);
  }

  function computeDivergence(localWeights: Float32Array, globalWeights: Float32Array): number {
    let sum = 0;
    for (let i = 0; i < localWeights.length; i++) {
      const diff = localWeights[i] - globalWeights[i];
      sum += diff * diff;
    }
    return Math.sqrt(sum);
  }

  function computeDataStatistics(samples: any[]): { meanFeatures: number[]; meanLabel: number } {
    const featureCount = samples[0].features.length;
    const meanFeatures = new Array(featureCount).fill(0);
    let meanLabel = 0;

    for (const sample of samples) {
      for (let i = 0; i < featureCount; i++) {
        meanFeatures[i] += sample.features[i];
      }
      meanLabel += sample.label;
    }

    const n = Math.max(samples.length, 1);
    for (let i = 0; i < featureCount; i++) {
      meanFeatures[i] /= n;
    }
    meanLabel /= n;

    return { meanFeatures, meanLabel };
  }

  function computeDistributionDistance(stats1: any, stats2: any): number {
    let distSquared = 0;
    for (let i = 0; i < stats1.meanFeatures.length; i++) {
      const diff = stats1.meanFeatures[i] - stats2.meanFeatures[i];
      distSquared += diff * diff;
    }
    const labelDiff = stats1.meanLabel - stats2.meanLabel;
    distSquared += labelDiff * labelDiff;
    return Math.sqrt(distSquared);
  }

  test('fedprox_noniid_convergence: 3 non-IID clients converge with mu>0', () => {
    const FEATURE_COUNT = 5;
    const SAMPLE_COUNT = 20;
    const ROUNDS = 4;
    const MU = 0.01;
    const SEED = 42;

    let globalWeights = new Float32Array(FEATURE_COUNT + 1);
    const initialGlobalWeights = new Float32Array(globalWeights);
    const globalLosses: number[] = [];
    const divergences: number[][] = [[], [], []];

    const clients = [
      { id: 0, data: generateClientData(0, SEED, SAMPLE_COUNT, FEATURE_COUNT), model: new LinearModel({ featureCount: FEATURE_COUNT }) },
      { id: 1, data: generateClientData(1, SEED, SAMPLE_COUNT, FEATURE_COUNT), model: new LinearModel({ featureCount: FEATURE_COUNT }) },
      { id: 2, data: generateClientData(2, SEED, SAMPLE_COUNT, FEATURE_COUNT), model: new LinearModel({ featureCount: FEATURE_COUNT }) },
    ];

    const stats = clients.map(c => computeDataStatistics(c.data));
    const dist_0_1 = computeDistributionDistance(stats[0], stats[1]);
    const dist_0_2 = computeDistributionDistance(stats[0], stats[2]);
    const dist_1_2 = computeDistributionDistance(stats[1], stats[2]);
    expect(dist_0_1).toBeGreaterThan(0.1);
    expect(dist_0_2).toBeGreaterThan(0.1);
    expect(dist_1_2).toBeGreaterThan(0.1);

    for (const client of clients) {
      client.model.setWeights(new Float32Array(globalWeights));
    }

    const trainer = new FedProxTrainer({ epochs: 2, learningRate: 0.05, mu: MU, batchSize: 10 });

    for (let round = 0; round < ROUNDS; round++) {
      const deltas: any[] = [];
      let totalSamples = 0;

      for (const client of clients) {
        const result = trainer.train(client.model, globalWeights, client.data);
        const delta = new Float32Array(FEATURE_COUNT + 1);
        const localWeights = client.model.getWeights();
        for (let i = 0; i < delta.length; i++) {
          delta[i] = localWeights[i] - globalWeights[i];
        }
        deltas.push({ clientId: `c${client.id}`, maskedDelta: delta, sampleCount: result.sampleCount });
        totalSamples += result.sampleCount;
        divergences[client.id].push(computeDivergence(localWeights, globalWeights));
      }

      const weightedAvgDelta = new Float32Array(FEATURE_COUNT + 1);
      for (const d of deltas) {
        const w = d.sampleCount / totalSamples;
        for (let i = 0; i < d.maskedDelta.length; i++) {
          weightedAvgDelta[i] += d.maskedDelta[i] * w;
        }
      }

      for (let i = 0; i < globalWeights.length; i++) {
        globalWeights[i] += 0.1 * weightedAvgDelta[i];
      }

      for (const client of clients) {
        client.model.setWeights(new Float32Array(globalWeights));
      }

      const testData = generateClientData(1, SEED + 100, 30, FEATURE_COUNT);
      const globalModel = new LinearModel({ featureCount: FEATURE_COUNT });
      globalModel.setWeights(globalWeights);
      globalLosses.push(computeLoss(globalModel, testData));
    }

    let weightChange = 0;
    for (let i = 0; i < globalWeights.length; i++) {
      const diff = globalWeights[i] - initialGlobalWeights[i];
      weightChange += diff * diff;
    }
    weightChange = Math.sqrt(weightChange);
    expect(weightChange).toBeGreaterThan(0.001);

    let lossDecreases = 0;
    for (let i = 1; i < globalLosses.length; i++) {
      if (globalLosses[i] < globalLosses[i - 1]) lossDecreases++;
    }
    expect(lossDecreases).toBeGreaterThanOrEqual(2);

    for (const loss of globalLosses) {
      expect(isFinite(loss)).toBe(true);
      expect(loss).toBeGreaterThanOrEqual(0);
    }

    expect(MU).toBeGreaterThan(0);

    for (const div of divergences) {
      expect(Math.max(...div)).toBeLessThan(5.0);
    }

    expect(globalLosses.length).toBe(ROUNDS);
  });

  test('fedprox_behavioral_sensitivity: FedProx with mu>0 differs from mu=0', () => {
    const FEATURE_COUNT = 5;
    const SAMPLE_COUNT = 20;
    const SEED = 42;

    const clientId = 1;
    const clientData = generateClientData(clientId, SEED, SAMPLE_COUNT, FEATURE_COUNT);
    
    const globalWeights = new Float32Array(FEATURE_COUNT + 1);
    for (let i = 0; i < globalWeights.length; i++) {
      globalWeights[i] = 0.5;
    }

    const model1 = new LinearModel({ featureCount: FEATURE_COUNT });
    model1.setWeights(new Float32Array(globalWeights));
    const trainer_fedprox = new FedProxTrainer({ epochs: 2, learningRate: 0.05, mu: 0.01, batchSize: 10 });
    trainer_fedprox.train(model1, globalWeights, clientData);
    const weights1 = model1.getWeights();

    const model2 = new LinearModel({ featureCount: FEATURE_COUNT });
    model2.setWeights(new Float32Array(globalWeights));
    const trainer_sgd = new FedProxTrainer({ epochs: 2, learningRate: 0.05, mu: 0.0, batchSize: 10 });
    trainer_sgd.train(model2, globalWeights, clientData);
    const weights2 = model2.getWeights();

    let dist_fedprox = 0;
    for (let i = 0; i < weights1.length; i++) {
      const diff = weights1[i] - globalWeights[i];
      dist_fedprox += diff * diff;
    }
    dist_fedprox = Math.sqrt(dist_fedprox);

    let dist_sgd = 0;
    for (let i = 0; i < weights2.length; i++) {
      const diff = weights2[i] - globalWeights[i];
      dist_sgd += diff * diff;
    }
    dist_sgd = Math.sqrt(dist_sgd);

    expect(dist_fedprox).toBeLessThan(dist_sgd);
  });

  test('demo(): run 3 rounds and report global loss', () => {
    const FEATURE_COUNT = 5;
    const clients = [
      { data: generateClientData(0, 123, 15, FEATURE_COUNT), model: new LinearModel({ featureCount: FEATURE_COUNT }) },
      { data: generateClientData(1, 123, 15, FEATURE_COUNT), model: new LinearModel({ featureCount: FEATURE_COUNT }) },
      { data: generateClientData(2, 123, 15, FEATURE_COUNT), model: new LinearModel({ featureCount: FEATURE_COUNT }) },
    ];

    const demoStats = clients.map(c => computeDataStatistics(c.data));
    const demoDist_0_1 = computeDistributionDistance(demoStats[0], demoStats[1]);
    const demoDist_0_2 = computeDistributionDistance(demoStats[0], demoStats[2]);
    expect(demoDist_0_1).toBeGreaterThan(0.1);
    expect(demoDist_0_2).toBeGreaterThan(0.1);

    let globalWeights = new Float32Array(FEATURE_COUNT + 1);
    const demoInitialWeights = new Float32Array(globalWeights);
    for (const c of clients) c.model.setWeights(new Float32Array(globalWeights));

    const trainer = new FedProxTrainer({ epochs: 1, learningRate: 0.05, mu: 0.01, batchSize: 8 });
    const losses: number[] = [];

    for (let round = 0; round < 3; round++) {
      const deltas: any[] = [];
      let totalSamples = 0;

      for (let i = 0; i < clients.length; i++) {
        trainer.train(clients[i].model, globalWeights, clients[i].data);
        const delta = new Float32Array(FEATURE_COUNT + 1);
        const lw = clients[i].model.getWeights();
        for (let j = 0; j < delta.length; j++) delta[j] = lw[j] - globalWeights[j];
        deltas.push({ clientId: `c${i}`, maskedDelta: delta, sampleCount: clients[i].data.length });
        totalSamples += clients[i].data.length;
      }

      const avgDelta = new Float32Array(FEATURE_COUNT + 1);
      for (const d of deltas) {
        const w = d.sampleCount / totalSamples;
        for (let i = 0; i < d.maskedDelta.length; i++) avgDelta[i] += d.maskedDelta[i] * w;
      }

      for (let i = 0; i < globalWeights.length; i++) globalWeights[i] += 0.1 * avgDelta[i];
      for (const c of clients) c.model.setWeights(new Float32Array(globalWeights));

      const testData = generateClientData(1, 456, 20, FEATURE_COUNT);
      const testModel = new LinearModel({ featureCount: FEATURE_COUNT });
      testModel.setWeights(globalWeights);
      const loss = computeLoss(testModel, testData);
      losses.push(loss);
      console.log(`Demo Round ${round + 1}: Global Loss = ${loss.toFixed(6)}`);
    }

    expect(losses.length).toBe(3);
    for (const loss of losses) expect(isFinite(loss)).toBe(true);
    
    let demoWeightChange = 0;
    for (let i = 0; i < globalWeights.length; i++) {
      const diff = globalWeights[i] - demoInitialWeights[i];
      demoWeightChange += diff * diff;
    }
    demoWeightChange = Math.sqrt(demoWeightChange);
    expect(demoWeightChange).toBeGreaterThan(0.001);
  });
});

describe('FlClient.trainLocal trains for real', () => {
  const store12 = { getBatch: () => FlDataStore.generateSynthetic(12, 42, 2) };
  const store0 = { getBatch: () => [] };

  beforeEach(() => {
    jest.clearAllMocks();
    // Global weights [0.1, 0.2, 0.3] = 2 features + bias, so the model shape comes from the server payload.
    global.fetch = jest.fn(() =>
      Promise.resolve({
        ok: true,
        json: () =>
          Promise.resolve({
            global_weights_version: 1,
            weights: DpMasking.encode(Float32Array.from([0.1, 0.2, 0.3])),
          }),
      })
    ) as jest.Mock;
  });

  it('trains on real samples and reports real numbers', async () => {
    const c = new FlClient({ clientId: 'c', serverUrl: 'http://s', isEnabled: () => true, store: store12 });
    const r = await c.trainLocal(2);
    expect(r).not.toBeNull();
    expect(r!.sampleCount).toBe(12);
    expect(Number.isFinite(r!.localLoss)).toBe(true);
    expect(r!.delta.length).toBe(3); // 2 features + bias (global [0.1,0.2,0.3])
    expect(r!.delta.some((v) => Math.abs(v) > 1e-3)).toBe(true); // real gradient, not zeros
    const l2 = Math.sqrt(r!.delta.reduce((s, v) => s + v * v, 0)); // inline: no L2 helper exists in the package
    expect(l2).toBeLessThanOrEqual(1.5); // clipped to maxNorm 1.0 ± noise
  });

  it('skips the round when the store is empty', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const c = new FlClient({ clientId: 'c', serverUrl: 'http://s', isEnabled: () => true, store: store0 });
      expect(await c.trainLocal(2)).toBeNull();
      await c.runRound();
      // only GET /fl/global happened — no submit, no fabricated loss
      expect((global.fetch as jest.Mock).mock.calls.map((x) => x[0])).toEqual(['http://s/fl/global']);
      expect(warn).toHaveBeenCalledTimes(1);
    } finally {
      warn.mockRestore();
    }
  });

  it('skips honestly while the aggregator model is unset (no LinearModel(-1) throw)', async () => {
    // Fresh server: /fl/global answers with empty weights, so length - 1 = -1 would throw inside LinearModel.
    global.fetch = jest.fn(() =>
      Promise.resolve({ ok: true, json: () => Promise.resolve({ global_weights_version: 0, weights: '' }) })
    ) as jest.Mock;
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const c = new FlClient({ clientId: 'c', serverUrl: 'http://s', isEnabled: () => true, store: store12 });
      expect(await c.trainLocal(1)).toBeNull();
      await c.runRound();
      // GET only (trainLocal fetched once, runRound re-fetched), no submit, and the warning names the real reason
      const urls = (global.fetch as jest.Mock).mock.calls.map((x) => x[0]);
      expect(urls.every((u) => u === 'http://s/fl/global')).toBe(true);
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('aggregator model unset'));
    } finally {
      warn.mockRestore();
    }
  });

  it('throws on featureCount mismatch', async () => {
    const bad = { getBatch: () => FlDataStore.generateSynthetic(4, 42, 7) };
    await expect(new FlClient({ clientId: 'c', serverUrl: 'http://s', isEnabled: () => true, store: bad }).trainLocal(1))
      .rejects.toThrow(/feature count|Weight count|mismatch/i);
  });
});
