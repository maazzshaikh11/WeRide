/**
 * Tests for EtaFeatureExtractor (F4.6).
 * 
 * Verifies:
 * - 5-feature extraction
 * - valid normalization and clamping
 * - finite label values
 * - no raw coordinates in features
 * - heading error calculation
 * - graceful handling of invalid/missing data
 * - deterministic output for deterministic input
 */

import { EtaFeatureExtractor, RouteSnapshot, LocationSnapshot } from '../src/fl/etaFeatureExtractor';

describe('EtaFeatureExtractor (F4.6 ETA Integration)', () => {
  let extractor: EtaFeatureExtractor;

  beforeEach(() => {
    extractor = new EtaFeatureExtractor();
  });

  describe('Feature extraction', () => {
    test('extracts exactly 5 features from valid route and location', () => {
      const route = {
        route_id: 'r1',
        distance_km: 5.0,
        eta_minutes: 10,
        path_points: [[37.7749, -122.4194], [37.7751, -122.4189]],
        destination: { lat: 37.7751, lng: -122.4189 },
      };

      const location = {
        lat: 37.7749,
        lng: -122.4194,
        speedMps: 10,
        headingDeg: 45,
        nisScore: 2.5,
        timestampHlc: '1000:0',
      };

      extractor.updateRoute(route);
      extractor.updateLocation(location);

      const sample = extractor.toFlSample();
      expect(sample).not.toBeNull();
      expect(sample!.features.length).toBe(5);
      expect(sample!.label).toBeDefined();
    });

    test('feature values are normalized and finite', () => {
      extractor.updateRoute({
        route_id: 'r1',
        distance_km: 30,
        eta_minutes: 45,
        path_points: [[0, 0], [1, 1]],
        destination: { lat: 1, lng: 1 },
      });

      extractor.updateLocation({
        lat: 0,
        lng: 0,
        speedMps: 12,
        headingDeg: 90,
        nisScore: 3,
        timestampHlc: '1000:0',
      });

      const sample = extractor.toFlSample();
      expect(sample).not.toBeNull();

      for (let i = 0; i < 5; i++) {
        expect(isFinite(sample!.features[i])).toBe(true);
        expect(sample!.features[i]).toBeGreaterThanOrEqual(0);
        expect(sample!.features[i]).toBeLessThanOrEqual(1);
      }

      expect(isFinite(sample!.label)).toBe(true);
    });

    test('clamps features to [0, 1] when inputs exceed max', () => {
      extractor.updateRoute({
        route_id: 'r1',
        distance_km: 100, // > 50 max
        eta_minutes: 200, // > 120 max
        path_points: [[0, 0], [1, 1]],
        destination: { lat: 1, lng: 1 },
      });

      extractor.updateLocation({
        lat: 0,
        lng: 0,
        speedMps: 30, // > 15 max
        headingDeg: 0,
        nisScore: 10, // > 5 max
        timestampHlc: '1000:0',
      });

      const sample = extractor.toFlSample();
      expect(sample).not.toBeNull();

      // All features should be clamped to [0, 1]
      for (let i = 0; i < 5; i++) {
        expect(sample!.features[i]).toBeLessThanOrEqual(1);
      }
    });

    test('heading error is computed correctly', () => {
      // Test with heading pointed away from destination (180 degree error)
      extractor.updateRoute({
        route_id: 'r1',
        distance_km: 5,
        eta_minutes: 10,
        path_points: [[37.7749, -122.4194], [37.7751, -122.4189]],
        destination: { lat: 37.7751, lng: -122.4189 }, // NE from start
      });

      extractor.updateLocation({
        lat: 37.7749,
        lng: -122.4194,
        speedMps: 5,
        headingDeg: 225, // SW (opposite of NE destination)
        nisScore: 2,
        timestampHlc: '1000:0',
      });

      const sample = extractor.toFlSample();
      expect(sample).not.toBeNull();

      // Feature [3] is heading error / 180
      // With 225 pointing opposite of ~45 to destination, error ≈ 180
      // So feature [3] should be close to 1
      expect(sample!.features[3]).toBeGreaterThan(0.8);
    });

    test('label is finite and reasonable', () => {
      extractor.updateRoute({
        route_id: 'r1',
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
      expect(isFinite(sample!.label)).toBe(true);

      // Initially, label should be negative (remaining < predicted)
      // because elapsed = 0, remaining = eta, label = (eta - eta) / eta = 0
      // Actually at t=0, remaining ≈ eta, so label ≈ 0
      expect(sample!.label).toBeGreaterThanOrEqual(-2);
      expect(sample!.label).toBeLessThanOrEqual(2);
    });
  });

  describe('Privacy: no raw coordinates', () => {
    test('raw lat/lng do not appear in features', () => {
      const lat = 37.7749;
      const lng = -122.4194;

      extractor.updateRoute({
        route_id: 'r1',
        distance_km: 5,
        eta_minutes: 10,
        path_points: [[lat, lng], [lat + 0.001, lng + 0.001]],
        destination: { lat: lat + 0.001, lng: lng + 0.001 },
      });

      extractor.updateLocation({
        lat,
        lng,
        speedMps: 10,
        headingDeg: 45,
        nisScore: 2,
        timestampHlc: '1000:0',
      });

      const sample = extractor.toFlSample();
      expect(sample).not.toBeNull();

      // Serialize features to check for raw coordinates
      const featuresStr = Array.from(sample!.features)
        .map(f => f.toString())
        .join(',');

      // Raw coordinates should NOT appear
      expect(featuresStr).not.toContain('37.7749');
      expect(featuresStr).not.toContain('-122.4194');

      // All features should be in [0, 1] range
      for (let i = 0; i < 5; i++) {
        expect(sample!.features[i]).toBeGreaterThanOrEqual(0);
        expect(sample!.features[i]).toBeLessThanOrEqual(1);
      }
    });
  });

  describe('Graceful degradation', () => {
    test('returns null when route is missing', () => {
      extractor.updateLocation({
        lat: 0,
        lng: 0,
        speedMps: 10,
        headingDeg: 45,
        nisScore: 2,
        timestampHlc: '1000:0',
      });

      const sample = extractor.toFlSample();
      expect(sample).toBeNull();
    });

    test('returns null when location is missing', () => {
      extractor.updateRoute({
        route_id: 'r1',
        distance_km: 5,
        eta_minutes: 10,
        path_points: [[0, 0], [1, 1]],
        destination: { lat: 1, lng: 1 },
      });

      const sample = extractor.toFlSample();
      expect(sample).toBeNull();
    });

    test('handles invalid ETA (zero or negative)', () => {
      extractor.updateRoute({
        route_id: 'r1',
        distance_km: 5,
        eta_minutes: 0, // Invalid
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
      expect(sample).toBeNull();
    });

    test('handles negative speed gracefully', () => {
      extractor.updateRoute({
        route_id: 'r1',
        distance_km: 5,
        eta_minutes: 10,
        path_points: [[0, 0], [1, 1]],
        destination: { lat: 1, lng: 1 },
      });

      extractor.updateLocation({
        lat: 0,
        lng: 0,
        speedMps: -5, // Invalid
        headingDeg: 45,
        nisScore: 2,
        timestampHlc: '1000:0',
      });

      const sample = extractor.toFlSample();
      expect(sample).not.toBeNull();
      // Speed should be clamped to 0
      expect(sample!.features[2]).toBe(0);
    });

    test('handles heading wraparound (359 -> 0)', () => {
      extractor.updateRoute({
        route_id: 'r1',
        distance_km: 5,
        eta_minutes: 10,
        path_points: [[0, 0], [0.01, 0.01]],
        destination: { lat: 0.01, lng: 0.01 },
      });

      extractor.updateLocation({
        lat: 0,
        lng: 0,
        speedMps: 10,
        headingDeg: 359, // Just before 360/0
        nisScore: 2,
        timestampHlc: '1000:0',
      });

      const sample = extractor.toFlSample();
      expect(sample).not.toBeNull();
      expect(sample!.features[3]).toBeGreaterThanOrEqual(0);
      expect(sample!.features[3]).toBeLessThanOrEqual(1);
    });

    test('handles NaN and Infinity in location', () => {
      extractor.updateRoute({
        route_id: 'r1',
        distance_km: 5,
        eta_minutes: 10,
        path_points: [[0, 0], [1, 1]],
        destination: { lat: 1, lng: 1 },
      });

      extractor.updateLocation({
        lat: 0,
        lng: 0,
        speedMps: NaN,
        headingDeg: 45,
        nisScore: 2,
        timestampHlc: '1000:0',
      });

      const sample = extractor.toFlSample();
      expect(sample).toBeNull();
    });
  });

  describe('Determinism', () => {
    test('same input produces same output', () => {
      const route = {
        route_id: 'r1',
        distance_km: 5,
        eta_minutes: 10,
        path_points: [[0, 0], [1, 1]],
        destination: { lat: 1, lng: 1 },
      };

      const location = {
        lat: 0,
        lng: 0,
        speedMps: 10,
        headingDeg: 45,
        nisScore: 2,
        timestampHlc: '1000:0',
      };

      extractor.updateRoute(route);
      extractor.updateLocation(location);

      const sample1 = extractor.toFlSample();

      // Reset and extract again with same inputs
      const extractor2 = new EtaFeatureExtractor();
      extractor2.updateRoute(route);
      extractor2.updateLocation(location);

      const sample2 = extractor2.toFlSample();

      // Features should match exactly (deterministic)
      if (sample1 && sample2) {
        for (let i = 0; i < 5; i++) {
          expect(sample2.features[i]).toBe(sample1.features[i]);
        }
        // Labels may differ slightly due to timing, so check approximate equality
        expect(Math.abs(sample2.label - sample1.label)).toBeLessThan(0.01);
      }
    });

    test('different inputs produce different samples', () => {
      const route = {
        route_id: 'r1',
        distance_km: 5,
        eta_minutes: 10,
        path_points: [[0, 0], [1, 1]],
        destination: { lat: 1, lng: 1 },
      };

      const location1 = {
        lat: 0,
        lng: 0,
        speedMps: 10,
        headingDeg: 45,
        nisScore: 2,
        timestampHlc: '1000:0',
      };

      const location2 = {
        lat: 0.5,
        lng: 0.5, // Different location
        speedMps: 5, // Different speed
        headingDeg: 90, // Different heading
        nisScore: 3,
        timestampHlc: '1000:1',
      };

      extractor.updateRoute(route);
      extractor.updateLocation(location1);
      const sample1 = extractor.toFlSample();

      extractor.reset();
      extractor.updateRoute(route);
      extractor.updateLocation(location2);
      const sample2 = extractor.toFlSample();

      // Samples should differ
      expect(sample1).not.toBeNull();
      expect(sample2).not.toBeNull();

      let differ = false;
      for (let i = 0; i < 5; i++) {
        if (sample1!.features[i] !== sample2!.features[i]) {
          differ = true;
          break;
        }
      }
      expect(differ).toBe(true);
    });
  });

  describe('isReady check', () => {
    test('isReady returns false when no data', () => {
      expect(extractor.isReady()).toBe(false);
    });

    test('isReady returns false with only route', () => {
      extractor.updateRoute({
        route_id: 'r1',
        distance_km: 5,
        eta_minutes: 10,
        path_points: [[0, 0], [1, 1]],
        destination: { lat: 1, lng: 1 },
      });

      expect(extractor.isReady()).toBe(false);
    });

    test('isReady returns false with only location', () => {
      extractor.updateLocation({
        lat: 0,
        lng: 0,
        speedMps: 10,
        headingDeg: 45,
        nisScore: 2,
        timestampHlc: '1000:0',
      });

      expect(extractor.isReady()).toBe(false);
    });

    test('isReady returns true with both route and location', () => {
      extractor.updateRoute({
        route_id: 'r1',
        distance_km: 5,
        eta_minutes: 10,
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

      expect(extractor.isReady()).toBe(true);
    });
  });
});
