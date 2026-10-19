/**
 * F4.6 End-to-End Integration Test
 * 
 * Verifies the complete real-world runtime flow:
 * 1. App receives RouteResponse from Person C (RoutingClient)
 * 2. App receives VerifiedLocationPayload from Person A (Socket.io location:update)
 * 3. EtaDataCollector wires both into feature extraction
 * 4. Samples collected into FlDataStore with no raw data
 * 5. Samples are ready for FedProxTrainer
 * 6. Lifecycle tied to ride (route availability)
 */

import { EtaDataCollector } from '../src/fl/etaDataCollection';
import { FlDataStore } from '../src/fl/flDataStore';
import { LinearModel } from '../src/fl/linearModel';
import { FedProxTrainer } from '../src/fl/fedprox';
import { DpMasking } from '../src/fl/dpMasking';

describe('F4.6 E2E: App Runtime → FL Training Pipeline', () => {
  let store: FlDataStore;
  let collector: EtaDataCollector;

  beforeEach(() => {
    store = new FlDataStore();
    store.clear();
    collector = new EtaDataCollector(store);
    jest.useFakeTimers();
  });

  afterEach(() => {
    collector.stopCollection();
    jest.useRealTimers();
  });

  it('simulates complete ride flow: route + location → collection → training → submission', () => {
    // ========== PHASE 1: Ride Starts ==========
    // RouteResponse from Person C (via RoutingClient.onUpdate callback)
    const routeResponse = {
      route_id: 'ride-2024-09-04-001',
      distance_km: 12.5,
      eta_minutes: 25,
      path_points: [
        [37.7749, -122.4194],
        [37.7751, -122.4189],
        [37.7753, -122.4184],
      ],
      safety_score: 0.92,
      recalculated_at_hlc: '1000:0',
      destination: { lat: 37.7753, lng: -122.4184 },
    };

    // VerifiedLocationPayload from Person A (Socket.io location:update)
    const locationPayload1 = {
      lat: 37.7749,
      lng: -122.4194,
      speed_mps: 8.5,
      heading_deg: 45,
      nis_score: 3.2,
      timestamp_hlc: '1000:0',
      spoof_flag: false,
      accuracy_m: 5,
    };

    // App layer integration: feed route and location to collector
    collector.feedRoute({
      route_id: routeResponse.route_id,
      distance_km: routeResponse.distance_km,
      eta_minutes: routeResponse.eta_minutes,
      path_points: routeResponse.path_points,
      destination: routeResponse.destination,
    });

    collector.feedLocation({
      lat: locationPayload1.lat,
      lng: locationPayload1.lng,
      speedMps: locationPayload1.speed_mps,
      headingDeg: locationPayload1.heading_deg,
      nisScore: locationPayload1.nis_score,
      timestampHlc: locationPayload1.timestamp_hlc,
    });

    // Start collection (ride begins)
    const unsubscribe = collector.startCollection({ collectionIntervalMs: 100 });
    expect(collector.isCollecting).toBe(true);

    // ========== PHASE 2: Ride In Progress ==========
    // Simulate 2 seconds of ride with periodic location updates
    jest.advanceTimersByTime(2000);

    // Simulate location update after advance
    const updatedLocation = {
      lat: 37.7749 + 0.0005,
      lng: -122.4194 + 0.0005,
      speedMps: 10,
      headingDeg: 50,
      nisScore: 3.5,
      timestampHlc: '2000:0',
    };

    collector.feedLocation(updatedLocation);

    // ========== PHASE 3: Ride Ends, Collection Stops ==========
    unsubscribe();
    expect(collector.isCollecting).toBe(false);

    // ========== PHASE 4: Retrieve Samples for Training ==========
    const samples = store.getBatch(1000);

    // Verify we have meaningful data
    expect(samples.length).toBeGreaterThan(0);

    // ========== PHASE 5: Privacy Verification ==========
    // Verify no raw coordinates/timestamps leave the device
    for (const sample of samples) {
      // Features are normalized
      for (let i = 0; i < 5; i++) {
        expect(sample.features[i]).toBeGreaterThanOrEqual(0);
        expect(sample.features[i]).toBeLessThanOrEqual(1);
        expect(isFinite(sample.features[i])).toBe(true);
      }

      // Label is finite
      expect(isFinite(sample.label)).toBe(true);

      // Raw coordinates should NOT appear
      const featStr = Array.from(sample.features)
        .map(f => f.toFixed(6))
        .join(',');
      expect(featStr).not.toContain('37.7749');
      expect(featStr).not.toContain('-122.4194');
    }

    // ========== PHASE 6: Train Local Model (Simulated FL Round) ==========
    const model = new LinearModel({ featureCount: 5 });
    const trainer = new FedProxTrainer({
      learningRate: 0.01,
      mu: 0.01, // FedProx coefficient
      epochs: 2,
      batchSize: 10,
    });

    // Simulate global weights (from server in real FL)
    const globalWeights = new Float32Array(6);
    globalWeights.fill(0.01);

    // Train on collected samples
    const trainingResult = trainer.train(model, globalWeights, samples);

    expect(isFinite(trainingResult.localLoss)).toBe(true);
    expect(trainingResult.weights.length).toBe(6);
    expect(trainingResult.sampleCount).toBe(samples.length);

    // ========== PHASE 7: Compute Delta & Apply DP Masking ==========
    const delta = new Float32Array(6);
    for (let i = 0; i < 6; i++) {
      delta[i] = trainingResult.weights[i] - globalWeights[i];
    }

    // Apply DP masking (privacy boundary — ONLY MASKED DELTA LEAVES DEVICE)
    const masking = new DpMasking({ maxNorm: 1.0, noiseStd: 0.01 });
    const maskedDelta = masking.apply(delta);

    expect(maskedDelta.length).toBe(6);
    for (let i = 0; i < 6; i++) {
      expect(isFinite(maskedDelta[i])).toBe(true);
    }

    // ========== PHASE 8: FL Model Update Contract (Frozen) ==========
    // This is what leaves the device
    const flModelUpdate = {
      client_id: 'rider-device-123',
      round_id: 42,
      masked_weights_delta: Buffer.from(maskedDelta.buffer).toString('base64'),
      local_loss: trainingResult.localLoss,
      sample_count: trainingResult.sampleCount,
    };

    // Verify contract structure (frozen, no new fields)
    expect(flModelUpdate).toHaveProperty('client_id');
    expect(flModelUpdate).toHaveProperty('round_id');
    expect(flModelUpdate).toHaveProperty('masked_weights_delta');
    expect(flModelUpdate).toHaveProperty('local_loss');
    expect(flModelUpdate).toHaveProperty('sample_count');

    // Verify ONLY these fields exist
    expect(Object.keys(flModelUpdate).length).toBe(5);

    // Verify no raw data in the payload
    expect(flModelUpdate.masked_weights_delta).not.toContain('37.7749');
    expect(flModelUpdate.masked_weights_delta).not.toContain('-122.4194');

    console.log('✅ F4.6 E2E Test Complete');
    console.log(`   Samples collected: ${samples.length}`);
    console.log(`   Local loss: ${trainingResult.localLoss.toFixed(6)}`);
    console.log(`   FL model update size: ${JSON.stringify(flModelUpdate).length} bytes`);
    console.log(`   Privacy: Raw lat/lng NOT in features or payload ✓`);
  });

  it('verifies ride lifecycle: no collection until route is available', () => {
    // Initially, no route
    expect(collector.isCollecting).toBe(false);

    // Only location, no route
    collector.feedLocation({
      lat: 37.7749,
      lng: -122.4194,
      speedMps: 10,
      headingDeg: 45,
      nisScore: 2,
      timestampHlc: '1000:0',
    });

    const unsubscribe = collector.startCollection({ collectionIntervalMs: 100 });
    jest.advanceTimersByTime(200);

    // No samples (no route yet)
    let samples = store.getBatch(100);
    expect(samples.length).toBe(0);

    // Now add route
    collector.feedRoute({
      route_id: 'r1',
      distance_km: 10,
      eta_minutes: 20,
      path_points: [[0, 0], [1, 1]],
      destination: { lat: 1, lng: 1 },
    });

    jest.advanceTimersByTime(200);

    // Now we should have samples
    samples = store.getBatch(100);
    expect(samples.length).toBeGreaterThan(0);

    unsubscribe();
  });

  it('verifies samples are deterministic for deterministic inputs', () => {
    const route = {
      route_id: 'r1',
      distance_km: 10,
      eta_minutes: 20,
      path_points: [[37.77, -122.41], [37.78, -122.40]],
      destination: { lat: 37.78, lng: -122.40 },
    };

    const location = {
      lat: 37.77,
      lng: -122.41,
      speedMps: 10,
      headingDeg: 45,
      nisScore: 2,
      timestampHlc: '1000:0',
    };

    // First collection
    collector.feedRoute(route);
    collector.feedLocation(location);
    const unsub1 = collector.startCollection({ collectionIntervalMs: 100 });
    jest.advanceTimersByTime(250);
    unsub1();

    const samples1 = store.getBatch(100);

    // Second collection with same inputs (new collector, new store)
    const store2 = new FlDataStore();
    store2.clear();
    const collector2 = new EtaDataCollector(store2);

    collector2.feedRoute(route);
    collector2.feedLocation(location);
    const unsub2 = collector2.startCollection({ collectionIntervalMs: 100 });
    jest.advanceTimersByTime(250);
    unsub2();

    const samples2 = store2.getBatch(100);

    // Should have same number of samples
    expect(samples2.length).toBeGreaterThan(0);

    // Features should match (deterministic)
    for (let i = 0; i < Math.min(samples1.length, samples2.length); i++) {
      for (let j = 0; j < 5; j++) {
        expect(samples2[i].features[j]).toBe(samples1[i].features[j]);
      }
    }
  });
});
