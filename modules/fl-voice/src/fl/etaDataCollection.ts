/**
 * F4.6: ETA Data Collection Integration
 * 
 * Wires RouteResponse + VerifiedLocationPayload into EtaFeatureExtractor,
 * producing FlSample entries that feed the FL training pipeline.
 * 
 * DESIGN:
 * The app layer controls the subscription lifecycle. EtaDataCollector provides:
 * 1. feedRoute() — update current route
 * 2. feedLocation() — update current location
 * 3. startCollection() — begin periodic sampling to FlDataStore
 * 4. stopCollection() — stop sampling and reset
 * 
 * Example usage (app layer):
 * ```
 * const collector = new EtaDataCollector(flDataStore);
 * 
 * // Subscribe to route updates (e.g., from RoutingClient or Socket.io)
 * routingClient.onUpdate = (route) => collector.feedRoute(route);
 * 
 * // Subscribe to location updates (e.g., from LocationPublisher)
 * locationPublisher.on('location', (loc) => collector.feedLocation(loc));
 * 
 * // Start sampling when ride begins
 * const unsubscribe = collector.startCollection();
 * 
 * // Stop sampling when ride ends
 * unsubscribe();
 * ```
 * 
 * Privacy guarantee: No raw lat/lng or timestamps enter FlDataStore.
 * Only normalized features are stored and used for training.
 */

import { EtaFeatureExtractor } from './etaFeatureExtractor';
import { FlDataStore } from './flDataStore';

export interface EtaDataCollectionParams {
  /**
   * Sample collection interval (ms). Default 1000 ms.
   * Every interval, toFlSample() is called and appended if valid.
   */
  collectionIntervalMs?: number;
}

/**
 * ETA Data Collector — manages feature extraction and storage lifecycle.
 * 
 * The app layer is responsible for:
 * 1. Creating a collector: `new EtaDataCollector(flDataStore)`
 * 2. Calling feedRoute/feedLocation as data arrives
 * 3. Calling startCollection() to begin sampling
 * 4. Calling stopCollection() or using the returned unsubscribe function to stop
 */
export class EtaDataCollector {
  private _extractor: EtaFeatureExtractor;
  private _store: FlDataStore;
  private _collectionTimer?: ReturnType<typeof setInterval>;
  private _collectionIntervalMs: number = 1000;
  private _sampleCount: number = 0;

  constructor(flDataStore: FlDataStore) {
    this._extractor = new EtaFeatureExtractor();
    this._store = flDataStore;
  }

  /**
   * Feed a route update to the extractor.
   * Call this whenever a new RouteResponse is available.
   */
  feedRoute(route: {
    route_id: string;
    distance_km: number;
    eta_minutes: number;
    path_points: number[][];
    destination: { lat: number; lng: number };
  }): void {
    this._extractor.updateRoute(route);
  }

  /**
   * Feed a location update to the extractor.
   * Call this whenever a new VerifiedLocationPayload is available.
   */
  feedLocation(location: {
    lat: number;
    lng: number;
    speedMps: number;
    headingDeg: number;
    nisScore: number;
    timestampHlc: string;
  }): void {
    this._extractor.updateLocation(location);
  }

  /**
   * Start collecting ETA features into FlDataStore.
   * Returns an unsubscribe function for cleanup.
   */
  startCollection(params: EtaDataCollectionParams = {}): () => void {
    if (this._collectionTimer) {
      console.warn('ETA collection already started; ignoring duplicate call');
      return () => this.stopCollection();
    }

    this._collectionIntervalMs = params.collectionIntervalMs ?? 1000;

    // Periodic sampling
    this._collectionTimer = setInterval(() => {
      const sample = this._extractor.toFlSample();
      if (sample) {
        this._store.append(sample);
        this._sampleCount++;
      }
    }, this._collectionIntervalMs);

    // Return cleanup function
    return () => this.stopCollection();
  }

  /**
   * Stop collecting ETA features and clean up.
   */
  stopCollection(): void {
    if (this._collectionTimer) {
      clearInterval(this._collectionTimer);
      this._collectionTimer = undefined;
    }
    this._extractor.reset();
    this._sampleCount = 0;
  }

  /**
   * Get the number of samples collected so far.
   */
  get sampleCount(): number {
    return this._sampleCount;
  }

  /**
   * Check if collection is currently active.
   */
  get isCollecting(): boolean {
    return this._collectionTimer !== undefined;
  }
}
