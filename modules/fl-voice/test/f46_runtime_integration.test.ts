/**
 * F4.6 Runtime Integration Tests
 * 
 * Verifies the complete end-to-end flow:
 * 1. App feeds RouteResponse + VerifiedLocationPayload to EtaDataCollector
 * 2. Collector samples extractor output into FlDataStore at regular intervals
 * 3. Samples are ready for FL training (FedProxTrainer)
 * 4. No raw data leaves the device
 * 5. Full lifecycle management (start/stop) works
 */

import { EtaDataCollector } from '../src/fl/etaDataCollection';
import { FlDataStore } from '../src/fl/flDataStore';
import { LinearModel } from '../src/fl/linearModel';
import { FedProxTrainer } from '../src/fl/fedprox';
import { DpMasking } from '../src/fl/dpMasking';

describe('F4.6 Runtime Integration: ETA Data Collection → FL Pipeline', () => {
  let collector: EtaDataCollector;
  let store: FlDataStore;

  beforeEach(() => {
    // Create a fresh store for each test
    store = new FlDataStore();
    // Clear any prior data from the MMKV backing store
    store.clear();
    collector = new EtaDataCollector(store);
    jest.useFakeTimers();
  });

  afterEach(() => {
    if (collector.isCollecting) {
      collector.stopCollection();
    }
    store.clear();
    jest.useRealTimers();
  });

  it('feeds route and location to collector, samples are stored', () => {
    const route = {
      route_id: 'test-route-1',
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
      nisScore: 2.5,
      timestampHlc: '1000:0',
    };

    // Feed route and location
    collector.feedRoute(route);
    collector.feedLocation(location);

    // Start collection with fast interval
    collector.startCollection({ collectionIntervalMs: 100 });

    // Advance timers to trigger sampling
    jest.advanceTimersByTime(250);

    const stored = store.getBatch(100);
    expect(stored.length).toBeGreaterThan(0);
    expect(collector.sampleCount).toBeGreaterThan(0);

    for (const sample of stored) {
      expect(sample.features.length).toBe(5);
      expect(isFinite(sample.label)).toBe(true);
      for (let i = 0; i < 5; i++) {
        expect(isFinite(sample.features[i])).toBe(true);
      }
    }

    collector.stopCollection();
  });

  it('lifecycle management: start/stop works correctly', () => {
    collector.feedRoute({
      route_id: 'r1',
      distance_km: 5,
      eta_minutes: 10,
      path_points: [[0, 0], [1, 1]],
      destination: { lat: 1, lng: 1 },
    });

    collector.feedLocation({
      lat: 0,
      lng: 0,
      speedMps: 5,
      headingDeg: 45,
      nisScore: 2,
      timestampHlc: '1000:0',
    });

    expect(collector.isCollecting).toBe(false);

    collector.startCollection({ collectionIntervalMs: 50 });
    expect(collector.isCollecting).toBe(true);

    jest.advanceTimersByTime(120);
    const count1 = collector.sampleCount;
    expect(count1).toBeGreaterThan(0);

    collector.stopCollection();
    expect(collector.isCollecting).toBe(false);

    const beforeStopCount = collector.sampleCount;
    jest.advanceTimersByTime(100);
    // Verify no more samples added after stop
    expect(collector.sampleCount).toBe(beforeStopCount);
  });

  it('handles location updates during collection', () => {
    const route = {
      route_id: 'r1',
      distance_km: 20,
      eta_minutes: 30,
      path_points: [[0, 0], [1, 1]],
      destination: { lat: 1, lng: 1 },
    };

    collector.feedRoute(route);

    // Initial location
    collector.feedLocation({
      lat: 0,
      lng: 0,
      speedMps: 10,
      headingDeg: 45,
      nisScore: 3,
      timestampHlc: '1000:0',
    });

    collector.startCollection({ collectionIntervalMs: 100 });
    jest.advanceTimersByTime(150);

    // Update location
    collector.feedLocation({
      lat: 0.5,
      lng: 0.5,
      speedMps: 12,
      headingDeg: 60,
      nisScore: 3.5,
      timestampHlc: '1060:0',
    });

    // Collect more samples with new location
    jest.advanceTimersByTime(150);
    collector.stopCollection();

    const samples = store.getBatch(100);
    expect(samples.length).toBeGreaterThan(0);

    // Verify features differ (vehicle moved and speed changed)
    if (samples.length > 2) {
      let differ = false;
      for (let i = 0; i < 5; i++) {
        if (Math.abs(samples[0].features[i] - samples[samples.length - 1].features[i]) > 0.01) {
          differ = true;
          break;
        }
      }
      expect(differ).toBe(true);
    }
  });

  it('samples from collector feed into FedProxTrainer pipeline', () => {
    const route = {
      route_id: 'r1',
      distance_km: 15,
      eta_minutes: 25,
      path_points: [[0, 0], [1, 1]],
      destination: { lat: 1, lng: 1 },
    };

    const location = {
      lat: 0,
      lng: 0,
      speedMps: 8,
      headingDeg: 45,
      nisScore: 2.5,
      timestampHlc: '1000:0',
    };

    collector.feedRoute(route);
    collector.feedLocation(location);

    collector.startCollection({ collectionIntervalMs: 100 });
    jest.advanceTimersByTime(250);
    collector.stopCollection();

    // Retrieve samples from store
    const samples = store.getBatch(100);
    expect(samples.length).toBeGreaterThan(0);

    // Create a model and trainer
    const model = new LinearModel({ featureCount: 5 });
    const trainer = new FedProxTrainer({ learningRate: 0.01, mu: 0.01, epochs: 1 });

    // Global weights (for FedProx)
    const globalWeights = new Float32Array(6);
    globalWeights.fill(0.05);

    // Train on collected samples
    const result = trainer.train(model, globalWeights, samples);

    expect(isFinite(result.localLoss)).toBe(true);
    expect(result.weights.length).toBe(6);

    // Compute delta
    const delta = new Float32Array(6);
    for (let i = 0; i < 6; i++) {
      delta[i] = result.weights[i] - globalWeights[i];
    }

    // Apply DP masking
    const masking = new DpMasking({ maxNorm: 1.0, noiseStd: 0.01 });
    const masked = masking.apply(delta);

    expect(masked.length).toBe(6);
    for (let i = 0; i < 6; i++) {
      expect(isFinite(masked[i])).toBe(true);
    }
  });

  it('prevents duplicate collection starts', () => {
    let consoleWarnCalled = false;
    const originalWarn = console.warn;
    console.warn = (msg: string) => {
      if (msg.includes('already started')) {
        consoleWarnCalled = true;
      }
    };

    collector.feedRoute({
      route_id: 'r1',
      distance_km: 5,
      eta_minutes: 10,
      path_points: [[0, 0], [1, 1]],
      destination: { lat: 1, lng: 1 },
    });

    collector.feedLocation({
      lat: 0,
      lng: 0,
      speedMps: 5,
      headingDeg: 45,
      nisScore: 2,
      timestampHlc: '1000:0',
    });

    collector.startCollection();
    collector.startCollection();

    expect(consoleWarnCalled).toBe(true);
    collector.stopCollection();

    console.warn = originalWarn;
  });

  it('privacy: no raw coordinates or timestamps in stored samples', () => {
    const latRaw = 37.7749;
    const lngRaw = -122.4194;

    collector.feedRoute({
      route_id: 'r1',
      distance_km: 10,
      eta_minutes: 20,
      path_points: [[latRaw, lngRaw], [latRaw + 0.001, lngRaw + 0.001]],
      destination: { lat: latRaw + 0.001, lng: lngRaw + 0.001 },
    });

    collector.feedLocation({
      lat: latRaw,
      lng: lngRaw,
      speedMps: 10,
      headingDeg: 45,
      nisScore: 2,
      timestampHlc: '1000:0',
    });

    collector.startCollection({ collectionIntervalMs: 100 });
    jest.advanceTimersByTime(250);
    collector.stopCollection();

    const samples = store.getBatch(100);
    expect(samples.length).toBeGreaterThan(0);

    for (const sample of samples) {
      const featuresStr = Array.from(sample.features)
        .map(f => f.toString())
        .join(',');

      // Raw coordinates should NOT appear
      expect(featuresStr).not.toContain('37.7749');
      expect(featuresStr).not.toContain('-122.4194');

      // All features should be normalized [0, 1]
      for (let i = 0; i < 5; i++) {
        expect(sample.features[i]).toBeGreaterThanOrEqual(0);
        expect(sample.features[i]).toBeLessThanOrEqual(1);
      }
    }
  });

  it('handles missing route gracefully', () => {
    // Feed only location, no route
    collector.feedLocation({
      lat: 0,
      lng: 0,
      speedMps: 10,
      headingDeg: 45,
      nisScore: 2,
      timestampHlc: '1000:0',
    });

    collector.startCollection({ collectionIntervalMs: 100 });
    jest.advanceTimersByTime(250);
    collector.stopCollection();

    // No samples should have been collected (no route)
    const samples = store.getBatch(100);
    expect(samples.length).toBe(0);
    expect(collector.sampleCount).toBe(0);
  });

  it('handles missing location gracefully', () => {
    // Feed only route, no location
    collector.feedRoute({
      route_id: 'r1',
      distance_km: 10,
      eta_minutes: 20,
      path_points: [[0, 0], [1, 1]],
      destination: { lat: 1, lng: 1 },
    });

    collector.startCollection({ collectionIntervalMs: 100 });
    jest.advanceTimersByTime(250);
    collector.stopCollection();

    // No samples should have been collected (no location)
    const samples = store.getBatch(100);
    expect(samples.length).toBe(0);
    expect(collector.sampleCount).toBe(0);
  });

  it('sample count increments correctly', () => {
    collector.feedRoute({
      route_id: 'r1',
      distance_km: 10,
      eta_minutes: 20,
      path_points: [[0, 0], [1, 1]],
      destination: { lat: 1, lng: 1 },
    });

    collector.feedLocation({
      lat: 0,
      lng: 0,
      speedMps: 10,
      headingDeg: 45,
      nisScore: 2,
      timestampHlc: '1000:0',
    });

    expect(collector.sampleCount).toBe(0);

    collector.startCollection({ collectionIntervalMs: 100 });
    jest.advanceTimersByTime(350);

    const countAfter = collector.sampleCount;
    expect(countAfter).toBeGreaterThan(0);
    expect(countAfter).toBeLessThanOrEqual(4); // ~350ms / 100ms = 3-4 samples

    collector.stopCollection();
  });
});
