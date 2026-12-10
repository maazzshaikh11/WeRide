/**
 * Local ride-data buffer for Federated Learning.
 * Stores typed feature/label pairs in MMKV box 'fl_data'.
 * Zero raw data leaves the device — only this structured buffer is used for training.
 *
 * Ported from fl_data_store.dart.
 */

import { MMKV } from 'react-native-mmkv';
import { Buffer } from 'buffer';

export interface FlSample {
  features: Float32Array;
  label: number;
}

/**
 * FlDataStore — MMKV-backed on-device training data buffer.
 *
 * Stores samples as JSON serialized objects. Each sample record includes:
 * - features: base64-encoded Float32Array
 * - label: numeric label
 *
 * The store operates locally only; no network calls. Samples are batched for training
 * and cleared after a round completes.
 */
export class FlDataStore {
  private _mmkv: MMKV;
  private _counter = 0; // monotonic sample ID for internal use

  constructor() {
    this._mmkv = new MMKV({ id: 'fl_data' });
  }

  /**
   * Append a single sample to the buffer.
   */
  append(sample: FlSample): void {
    const key = `sample_${this._counter++}`;
    const serialized = this._serializeSample(sample);
    this._mmkv.set(key, serialized);
  }

  /**
   * Retrieve up to `count` samples from the buffer.
   * Returns samples in insertion order.
   *
   * shortcut: samples are never removed (clear() is never called) and always come back oldest-first, so repeated
   * rounds retrain on the same stale samples and erode DP protection; upgrade when collection is wired and a round
   * can retire what it consumed.
   */
  getBatch(count: number): FlSample[] {
    const keys = this._mmkv.getAllKeys();
    const batch: FlSample[] = [];

    for (let i = 0; i < Math.min(count, keys.length); i++) {
      const key = keys[i];
      const serialized = this._mmkv.getString(key);
      if (serialized) {
        batch.push(this._deserializeSample(serialized));
      }
    }

    return batch;
  }

  /**
   * Clear all samples from the buffer.
   * Called after a round completes or for privacy resets.
   */
  clear(): void {
    const keys = this._mmkv.getAllKeys();
    for (const key of keys) {
      this._mmkv.delete(key);
    }
    this._counter = 0;
  }

  /**
   * Number of samples currently in the buffer.
   */
  size(): number {
    return this._mmkv.getAllKeys().length;
  }

  /**
   * Generate deterministic synthetic samples for testing (Option C toy model).
   * Uses a seeded RNG to produce reproducible feature/label pairs.
   *
   * Each sample: 5 features (ride metrics), binary label (0/1).
   */
  static generateSynthetic(
    count: number,
    seed: number = 42,
    featureCount: number = 5
  ): FlSample[] {
    const samples: FlSample[] = [];
    let state = seed;

    for (let i = 0; i < count; i++) {
      const features = new Float32Array(featureCount);

      // Seeded LCG for reproducibility
      for (let j = 0; j < featureCount; j++) {
        state = (state * 1103515245 + 12345) & 0x7fffffff;
        features[j] = (state % 100) / 100.0;
      }

      // Label: deterministic based on seed + index
      state = (state * 1103515245 + 12345) & 0x7fffffff;
      const label = state % 2;

      samples.push({ features, label });
    }

    return samples;
  }

  /**
   * Serialize a sample to JSON string (base64-encode Float32Array).
   */
  private _serializeSample(sample: FlSample): string {
    const featuresB64 = Buffer.from(sample.features.buffer).toString('base64');
    return JSON.stringify({
      features: featuresB64,
      label: sample.label,
    });
  }

  /**
   * Deserialize a JSON string back to FlSample.
   */
  private _deserializeSample(serialized: string): FlSample {
    const obj = JSON.parse(serialized);
    const featuresB64: string = obj.features;
    const buffer = Buffer.from(featuresB64, 'base64');
    // Create Float32Array from buffer with proper alignment
    const features = new Float32Array(buffer.buffer, buffer.byteOffset, buffer.length / 4);
    return {
      features,
      label: obj.label,
    };
  }
}
