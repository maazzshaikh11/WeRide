/**
 * On-device FL client.
 * - Trains a small model locally on ride data (MMKV box 'fl_data')
 * - Computes weight delta vs global weights
 * - Applies DP masking (clip + noise)
 * - POSTs fl_model_update to the aggregation server
 *
 * FedProx: loss = local_loss(w) + (mu/2) * ||w - w_global||^2
 *
 * Ported from fl_client.dart.
 */

import { DpMasking } from './dpMasking';
import { DeltaGenerator } from './delta';
import { FedProxTrainer } from './fedprox';
import { FlDataStore, FlSample } from './flDataStore';
import { LinearModel } from './linearModel';
import { authedFetch, getIdToken, TokenSource } from '@app/services/idToken';
import { MMKV } from 'react-native-mmkv';

/** Result of one local training round: the DP-masked delta plus the honest numbers behind it. */
export interface TrainLocalResult {
  delta: Float32Array;
  localLoss: number;
  sampleCount: number;
}

export interface FlClientParams {
  clientId: string;
  serverUrl: string;
  masking?: DpMasking;
  mu?: number; // FedProx proximal coefficient
  /**
   * Consent gate, checked before every network call and before training. The app binds it to the rider's
   * "Improve ETAs for everyone" setting (Me > Privacy). Omitted = no consent: the client never trains or uploads.
   */
  isEnabled?: () => boolean;
  /** Firebase ID token source: the server requires `Authorization: Bearer <idToken>` on /fl/*. Defaults to the rider's token. */
  getToken?: TokenSource;
  /** F4.4: max retry attempts for an offline-queued submission before it is dropped. */
  maxRetries?: number;
  /**
   * Local training samples. Defaults to the on-device `fl_data` buffer; injected in tests so training runs on
   * known samples. An empty source means there is nothing to train on, and the round is skipped.
   */
  store?: { getBatch: () => FlSample[] };
}

/**
 * Payload structure matching contracts/fl_model_update.json (frozen).
 * ONLY these 5 fields leave the device — no raw ride data.
 */
export interface FlModelUpdatePayload {
  client_id: string;
  round_id: number;
  masked_weights_delta: string; // base64-encoded
  local_loss: number;
  sample_count: number;
}

/**
 * Server response for global weights (F2.3).
 * Contains current global model weights and version for tracking.
 */
export interface GlobalWeightsResponse {
  global_weights_version: number;
  weights: string; // base64-encoded Float32Array
}

/**
 * Queued submission for offline retry (F4.4).
 * Stores the already-prepared payload (with base64-encoded delta).
 */
interface QueuedSubmission {
  payload: FlModelUpdatePayload;
  attempts: number;
  lastAttemptAt: number;
}

export class FlClient {
  readonly clientId: string;
  readonly serverUrl: string;
  readonly masking: DpMasking;
  readonly mu: number;
  readonly maxRetries: number;
  private readonly _isEnabled: () => boolean;
  private readonly _getToken: TokenSource;
  private readonly _store: { getBatch: () => FlSample[] };

  private _globalWeights?: Float32Array;
  private _globalWeightsVersion = 0;
  private _trainedAgainstVersion?: number; // F4.3
  private _skipReason?: string; // why the last trainLocal returned null, for runRound's one honest warning
  private _round = 0;

  // F4.4: offline retry queue in MMKV (payload only — already contract-valid)
  private readonly _mmkv: MMKV;
  private static readonly _pendingQueueKey = 'fl_pending_submissions';
  /** Upper bound on samples per round, so a long-lived buffer cannot make training unbounded. */
  private static readonly _maxTrainSamples = 256;

  constructor(params: FlClientParams) {
    this.clientId = params.clientId;
    this.serverUrl = params.serverUrl;
    this.masking = params.masking ?? new DpMasking();
    this.mu = params.mu ?? 0.01;
    this.maxRetries = params.maxRetries ?? 3;
    this._isEnabled = params.isEnabled ?? (() => false);
    this._getToken = params.getToken ?? getIdToken;
    const dataStore = params.store ? null : new FlDataStore();
    this._store = params.store ?? { getBatch: () => dataStore!.getBatch(FlClient._maxTrainSamples) };
    this._mmkv = new MMKV({ id: `fl_client_${this.clientId}` });
  }

  /** true when the rider has opted in to contribute model updates. */
  get enabled(): boolean {
    try {
      return this._isEnabled() === true;
    } catch {
      return false;
    }
  }

  /** Version of the currently held global weights. */
  get globalWeightsVersion(): number {
    return this._globalWeightsVersion;
  }

  /** Version the current trained model is based on (F4.3). */
  get trainedAgainstVersion(): number | undefined {
    return this._trainedAgainstVersion;
  }

  /** Current global weights (read-only). */
  get globalWeights(): Float32Array | undefined {
    return this._globalWeights;
  }

  /** F4.4: number of submissions waiting in the offline queue. */
  get pendingQueueSize(): number {
    try {
      const queueJson = this._mmkv.getString(FlClient._pendingQueueKey);
      if (!queueJson) return 0;
      return (JSON.parse(queueJson) as QueuedSubmission[]).length;
    } catch {
      return 0;
    }
  }

  /**
   * Fetch current global weights from the server. The hardened server requires a
   * Bearer ID token and answers { global_weights_version, weights: base64 }.
   * A failure must not corrupt the already-held weights/version (F4.4).
   */
  async fetchGlobal(): Promise<void> {
    if (!this.enabled) return;
    const res = await authedFetch(`${this.serverUrl}/fl/global`, {}, this._getToken);
    if (!res.ok) throw new Error(`Failed to fetch global weights: HTTP ${res.status}`);
    const data = await res.json();
    // Version is server-maintained (F4.3); a versionless response (older stubs/contracts) reads as 0.
    const version = data.global_weights_version;
    if (version !== undefined && (typeof version !== 'number' || version < 0)) {
      throw new Error(
        `Invalid global_weights_version: expected non-negative number, got ${typeof version} (${version})`,
      );
    }
    this._globalWeights = FlClient._decodeWeights(data.weights);
    this._globalWeightsVersion = version ?? 0;
  }

  /** Tolerant decode: the server sends base64; tests/older callers may pass an array. */
  private static _decodeWeights(raw: unknown): Float32Array {
    if (typeof raw === 'string') {
      try {
        return DpMasking.decode(raw);
      } catch (err) {
        throw new Error(`Failed to decode global weights from base64: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    if (Array.isArray(raw)) return new Float32Array(raw.length);
    throw new Error(`Invalid weights: expected base64 string or array, got ${typeof raw}`);
  }

  /**
   * Train locally for `epochs` on the on-device samples. Returns the DP-masked delta with its real loss and sample
   * count, or null when consent is off or the local buffer is empty (nothing honest to train on).
   */
  async trainLocal(epochs: number): Promise<TrainLocalResult | null> {
    if (!this.enabled) {
      this._skipReason = 'learning consent off';
      return null;
    }
    const samples = this._store.getBatch();
    if (samples.length === 0) {
      this._skipReason = 'no local samples to train on';
      return null;
    }
    if (!this._globalWeights) await this.fetchGlobal();
    const globalWeights = this._globalWeights;
    if (!globalWeights) {
      this._skipReason = 'learning consent off';
      return null; // consent revoked while fetching
    }
    // A fresh aggregator has no model yet: `length - 1` would be -1 and throw inside LinearModel.
    if (globalWeights.length < 2) {
      this._skipReason = 'aggregator model unset';
      return null;
    }
    // F4.3: capture the version THIS training is based on
    this._trainedAgainstVersion = this._globalWeightsVersion;
    // The server's weight vector decides the model shape: [w1..wN, bias]. A feature-count mismatch against the
    // stored samples is the trainer's to throw — fail loud rather than train on garbage.
    const model = new LinearModel({ featureCount: globalWeights.length - 1 });
    model.setWeights(globalWeights);
    const trained = new FedProxTrainer({ epochs, mu: this.mu }).train(model, globalWeights, samples);
    const delta = DeltaGenerator.compute(trained.weights, globalWeights);
    // DP masking happens exactly once, here: submit() only encodes what it is handed.
    return {
      delta: this.masking.apply(delta),
      localLoss: trained.localLoss,
      sampleCount: trained.sampleCount,
    };
  }

  /** Validate that the payload contains ONLY the 5 contract fields (no raw data drifts in). */
  private _validatePayload(payload: FlModelUpdatePayload): void {
    const keys = Object.keys(payload).sort();
    const requiredKeys = ['client_id', 'local_loss', 'masked_weights_delta', 'round_id', 'sample_count'];
    if (keys.length !== requiredKeys.length || keys.some((k, i) => k !== requiredKeys[i])) {
      throw new Error(
        `Payload fields must be exactly ${JSON.stringify(requiredKeys)}, got ${JSON.stringify(keys)}`,
      );
    }
    if (typeof payload.client_id !== 'string') throw new Error(`client_id must be string, got ${typeof payload.client_id}`);
    if (typeof payload.round_id !== 'number' || payload.round_id < 0) throw new Error(`round_id must be non-negative number, got ${payload.round_id}`);
    if (typeof payload.masked_weights_delta !== 'string') throw new Error(`masked_weights_delta must be string (base64), got ${typeof payload.masked_weights_delta}`);
    if (typeof payload.local_loss !== 'number') throw new Error(`local_loss must be number, got ${typeof payload.local_loss}`);
    if (typeof payload.sample_count !== 'number' || payload.sample_count < 0) throw new Error(`sample_count must be non-negative number, got ${payload.sample_count}`);
  }

  // ---------------------------------------------------------------- offline queue (F4.4)

  private _loadPendingQueue(): QueuedSubmission[] {
    try {
      const queueJson = this._mmkv.getString(FlClient._pendingQueueKey);
      if (!queueJson) return [];
      const queue = JSON.parse(queueJson) as QueuedSubmission[];
      return Array.isArray(queue) ? queue : [];
    } catch {
      return [];
    }
  }

  private _savePendingQueue(queue: QueuedSubmission[]): void {
    if (queue.length === 0) {
      this._mmkv.delete(FlClient._pendingQueueKey);
    } else {
      this._mmkv.set(FlClient._pendingQueueKey, JSON.stringify(queue));
    }
  }

  /** Queue a failed submission for later retry. Only the 5 contract-approved fields are persisted. */
  private _queueSubmissionForRetry(payload: FlModelUpdatePayload): void {
    const queue = this._loadPendingQueue();
    queue.push({ payload, attempts: 1, lastAttemptAt: Date.now() });
    this._savePendingQueue(queue);
  }

  /**
   * Retry queued submissions (call on reconnection). Returns how many were sent.
   * Drops submissions past maxRetries; increments attempts on failures.
   */
  async retryQueuedSubmissions(): Promise<number> {
    if (!this.enabled) return 0; // consent withdrawn: queued deltas must not leave the device
    const queue = this._loadPendingQueue();
    let successCount = 0;
    let i = 0;
    while (i < queue.length) {
      const submission = queue[i];
      if (submission.attempts > this.maxRetries) {
        queue.splice(i, 1);
        continue;
      }
      try {
        const res = await authedFetch(
          `${this.serverUrl}/fl/submit`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(submission.payload),
          },
          this._getToken,
        );
        if (res.ok) {
          queue.splice(i, 1);
          successCount++;
        } else {
          throw new Error(`HTTP ${res.status}`);
        }
      } catch {
        submission.attempts++;
        submission.lastAttemptAt = Date.now();
        queue[i] = submission;
        i++;
      }
    }
    this._savePendingQueue(queue);
    return successCount;
  }

  /** F4.4: test hook — retry the queue as if reconnection happened. */
  async simulateReconnect(): Promise<void> {
    await this.retryQueuedSubmissions();
  }

  // ---------------------------------------------------------------- round operations

  /** Submit the masked weight delta to the server. On failure the payload is queued for offline retry (F4.4). */
  async submit(maskedDelta: Float32Array, localLoss: number, sampleCount: number): Promise<void> {
    if (!this.enabled) return;
    const payload: FlModelUpdatePayload = {
      client_id: this.clientId,
      round_id: this._round,
      masked_weights_delta: DpMasking.encode(maskedDelta),
      local_loss: localLoss,
      sample_count: sampleCount,
    };
    // Validate payload conforms to contract before anything leaves the device
    this._validatePayload(payload);
    try {
      const res = await authedFetch(
        `${this.serverUrl}/fl/submit`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        },
        this._getToken,
      );
      if (!res.ok) throw new Error(`FL submission failed with status ${res.status}`);
      // Success: only now advance the round
      this._round++;
    } catch (err) {
      // F4.4: queue for offline retry instead of losing the update
      console.warn(`Submit failed for round ${this._round}, queuing for retry:`, err);
      this._queueSubmissionForRetry(payload);
      // Do NOT advance round_id — the queued submission keeps the same round_id
      throw err;
    }
  }

  /**
   * Full round: fetch global → train → submit. Skipped (no submit, no round
   * advance) when there is nothing to train on. Returns the local result so the
   * caller can log the round it actually completed.
   */
  async runRound(epochs = 3): Promise<{ localLoss: number; sampleCount: number } | null> {
    if (!this.enabled) return null;
    await this.fetchGlobal();
    const trained = await this.trainLocal(epochs);
    if (!trained) {
      console.warn(`FL round skipped: ${this._skipReason}`);
      return null;
    }
    await this.submit(trained.delta, trained.localLoss, trained.sampleCount);
    return { localLoss: trained.localLoss, sampleCount: trained.sampleCount };
  }
}
