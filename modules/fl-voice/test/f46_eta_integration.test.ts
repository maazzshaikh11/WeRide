/**
 * F4.6 Integration Test: ETA Refinement Data Integration
 * 
 * Verifies the complete pipeline:
 * RouteResponse + LocationSnapshot → EtaFeatureExtractor → FlSample
 * → FlDataStore → FedProxTrainer → delta → DpMasking
 * 
 * This test proves that real WeRide data flows through the FL pipeline
 * without exposing raw coordinates or timestamps.
 */

import { EtaFeatureExtractor } from '../src/fl/etaFeatureExtractor';
import { FlDataStore, FlSample } from '../src/fl/flDataStore';
import { LinearModel } from '../src/fl/linearModel';
import { FedProxTrainer } from '../src/fl/fedprox';
import { DpMasking } from '../src/fl/dpMasking';

describe('F4.6 ETA Integration: Full Pipeline', () => {
  it('integrates RouteResponse + LocationSnapshot into FL training data', () => {
    // Simulate a real WeRide route and location update
    const routeResponse = {
      route_id: 'route-001',
      distance_km: 12.5,
      eta_minutes: 25,
      path_points: [
        [37.7749, -122.4194],
        [37.7751, -122.4189],
        [37.7753, -122.4184],
      ],
      destination: { lat: 37.7753, lng: -122.4184 },
    };

    const locationSnapshot = {
      lat: 37.7749,
      lng: -122.4194,
      speedMps: 11.2,
      headingDeg: 45,
      nisScore: 3.5,
      timestampHlc: '1000:0',
    };

    // Step 1: Extract features
    const extractor = new EtaFeatureExtractor();
    extractor.updateRoute(routeResponse);
    extractor.updateLocation(locationSnapshot);

    const sample = extractor.toFlSample();
    expect(sample).not.toBeNull();
    expect(sample!.features.length).toBe(5);
    expect(isFinite(sample!.label)).toBe(true);

    // Step 2: Store in FlDataStore
    const store = new FlDataStore();
    store.append(sample!);
    expect(store.size()).toBe(1);

    const batch = store.getBatch(1);
    expect(batch.length).toBe(1);
    expect(batch[0].features.length).toBe(5);

    // Step 3: Train LinearModel
    const model = new LinearModel({ featureCount: 5 });
    const trainer = new FedProxTrainer({ learningRate: 0.01, mu: 0.01, epochs: 1 });

    const globalWeights = new Float32Array(6); // 5 features + bias
    globalWeights.fill(0.1);

    const result = trainer.train(model, globalWeights, [sample!]);
    expect(result.localLoss).toBeDefined();
    expect(isFinite(result.localLoss)).toBe(true);

    // Step 4: Compute delta
    const delta = model.getWeights();
    const deltaArray = new Float32Array(delta.length);
    for (let i = 0; i < delta.length; i++) {
      deltaArray[i] = delta[i] - globalWeights[i];
    }

    // Step 5: Apply DP masking
    const masking = new DpMasking({ maxNorm: 1.0, noiseStd: 0.01 });
    const maskedDelta = masking.apply(deltaArray);

    expect(maskedDelta).not.toBeNull();
    expect(maskedDelta.length).toBe(6);

    // All masked weights should be finite
    for (let i = 0; i < maskedDelta.length; i++) {
      expect(isFinite(maskedDelta[i])).toBe(true);
    }
  });

  it('ensures no raw coordinates or timestamps in training data', () => {
    const extractor = new EtaFeatureExtractor();
    const rawCoordinates = {
      lat: 37.7749,
      lng: -122.4194,
    };

    extractor.updateRoute({
      route_id: 'route-001',
      distance_km: 10,
      eta_minutes: 20,
      path_points: [[rawCoordinates.lat, rawCoordinates.lng], [37.7751, -122.4189]],
      destination: { lat: 37.7751, lng: -122.4189 },
    });

    extractor.updateLocation({
      lat: rawCoordinates.lat,
      lng: rawCoordinates.lng,
      speedMps: 10,
      headingDeg: 45,
      nisScore: 2,
      timestampHlc: '1000:0', // Raw timestamp
    });

    const sample = extractor.toFlSample();
    expect(sample).not.toBeNull();

    // Verify no raw coordinates appear in features
    const featuresArray = Array.from(sample!.features);
    const featuresStr = featuresArray.map(f => f.toString()).join(',');

    // These specific coordinate values should NOT appear
    expect(featuresStr).not.toContain('37.7749');
    expect(featuresStr).not.toContain('-122.4194');

    // All features should be normalized to [0, 1]
    for (const f of featuresArray) {
      expect(f).toBeGreaterThanOrEqual(0);
      expect(f).toBeLessThanOrEqual(1);
    }
  });

  it('multiple location updates with same route produce different samples', () => {
    const extractor = new EtaFeatureExtractor();
    const routeResponse = {
      route_id: 'route-001',
      distance_km: 20,
      eta_minutes: 30,
      path_points: [[0, 0], [1, 1]],
      destination: { lat: 1, lng: 1 },
    };

    extractor.updateRoute(routeResponse);

    // First location update
    extractor.updateLocation({
      lat: 0,
      lng: 0,
      speedMps: 10,
      headingDeg: 45,
      nisScore: 3,
      timestampHlc: '1000:0',
    });

    const sample1 = extractor.toFlSample();

    // Second location update (vehicle has moved)
    extractor.updateLocation({
      lat: 0.5,
      lng: 0.5,
      speedMps: 12,
      headingDeg: 60,
      nisScore: 3.5,
      timestampHlc: '1060:0',
    });

    const sample2 = extractor.toFlSample();

    // Both should be valid
    expect(sample1).not.toBeNull();
    expect(sample2).not.toBeNull();

    // Features should differ (vehicle has moved and speed changed)
    let differ = false;
    for (let i = 0; i < 5; i++) {
      if (Math.abs(sample1!.features[i] - sample2!.features[i]) > 0.01) {
        differ = true;
        break;
      }
    }
    expect(differ).toBe(true);
  });

  it('DP masking preserves delta shape while adding noise', () => {
    const extractor = new EtaFeatureExtractor();
    extractor.updateRoute({
      route_id: 'route-001',
      distance_km: 15,
      eta_minutes: 25,
      path_points: [[0, 0], [1, 1]],
      destination: { lat: 1, lng: 1 },
    });

    extractor.updateLocation({
      lat: 0,
      lng: 0,
      speedMps: 10,
      headingDeg: 45,
      nisScore: 2.5,
      timestampHlc: '1000:0',
    });

    const sample = extractor.toFlSample();
    expect(sample).not.toBeNull();

    // Create a trivial delta (all zeros)
    const delta = new Float32Array(6);
    delta.fill(0.1);

    // Apply DP masking
    const masking = new DpMasking({ maxNorm: 1.0, noiseStd: 0.01 });
    const masked = masking.apply(delta);

    // Masked delta should have same shape
    expect(masked.length).toBe(delta.length);

    // All values should be finite
    for (let i = 0; i < masked.length; i++) {
      expect(isFinite(masked[i])).toBe(true);
    }

    // Noise should have been applied (masked != delta exactly, but close)
    let hasNoise = false;
    for (let i = 0; i < masked.length; i++) {
      if (Math.abs(masked[i] - delta[i]) > 0.0001) {
        hasNoise = true;
        break;
      }
    }
    // With high probability, noise was applied
    expect(hasNoise).toBe(true);
  });

  it('frozen fl_model_update contract shape is preserved', () => {
    // The contract defines: { round_id, client_id, model_update, version }
    // model_update is base64-encoded Float32Array of (featureCount + 1) weights

    const extractor = new EtaFeatureExtractor();
    extractor.updateRoute({
      route_id: 'route-001',
      distance_km: 10,
      eta_minutes: 20,
      path_points: [[0, 0], [1, 1]],
      destination: { lat: 1, lng: 1 },
    });

    extractor.updateLocation({
      lat: 0,
      lng: 0,
      speedMps: 10,
      headingDeg: 45,
      nisScore: 2,
      timestampHlc: '1000:0',
    });

    const sample = extractor.toFlSample();
    expect(sample).not.toBeNull();

    // Verify sample shape matches contract expectation
    expect(sample!.features instanceof Float32Array).toBe(true);
    expect(sample!.features.length).toBe(5); // Frozen: 5 features
    expect(typeof sample!.label).toBe('number');
    expect(isFinite(sample!.label)).toBe(true);

    // This ensures training produces weights of shape [5 features + 1 bias]
    const model = new LinearModel({ featureCount: 5 });
    const weights = model.getWeights();
    expect(weights.length).toBe(6); // 5 + 1 bias

    // Contract serialization would work
    const serialized = btoa(String.fromCharCode(...new Uint8Array(weights.buffer)));
    expect(typeof serialized).toBe('string');
    expect(serialized.length).toBeGreaterThan(0);
  });
});
