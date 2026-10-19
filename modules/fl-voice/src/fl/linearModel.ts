/**
 * Minimal on-device linear model for Federated Learning.
 * Pure TypeScript implementation (no TFLite/ML framework).
 *
 * Architecture: Linear regressor/classifier
 *   - Weights: [w1, w2, ..., wN, bias]
 *   - Forward: output = sum(wi * featurei) + bias
 *   - Supports clone, delta computation, parameter counting
 *
 * Independent of ML runtime (can be swapped for TFLite model later).
 * Ported from linear_model.dart.
 */

export interface LinearModelParams {
  featureCount?: number;
  initStd?: number;
}

/**
 * LinearModel — minimal weight vector with forward pass.
 *
 * Weights are stored as:
 *   [w1, w2, ..., wN, bias]
 * where N = featureCount
 */
export class LinearModel {
  private _weights: Float32Array;
  readonly featureCount: number;

  /**
   * Initialize with random weights (deterministic if seed is set via Math.random control).
   * For deterministic tests, seed before construction or pass precomputed weights.
   */
  constructor(params: LinearModelParams = {}) {
    this.featureCount = params.featureCount ?? 5;
    const initStd = params.initStd ?? 0.01;

    // Weights + bias = featureCount + 1
    this._weights = new Float32Array(this.featureCount + 1);

    // Initialize with small random values (scaled by initStd)
    for (let i = 0; i < this._weights.length; i++) {
      this._weights[i] = (Math.random() - 0.5) * 2 * initStd;
    }
  }

  /**
   * Forward pass: compute output = sum(wi * featurei) + bias
   */
  forward(features: Float32Array): number {
    if (features.length !== this.featureCount) {
      throw new Error(
        `Feature count mismatch: expected ${this.featureCount}, got ${features.length}`
      );
    }

    let output = this._weights[this.featureCount]; // bias
    for (let i = 0; i < this.featureCount; i++) {
      output += this._weights[i] * features[i];
    }
    return output;
  }

  /**
   * Number of parameters (weights + bias).
   */
  nParams(): number {
    return this._weights.length;
  }

  /**
   * Get weights as a copy (immutable view).
   */
  getWeights(): Float32Array {
    return new Float32Array(this._weights);
  }

  /**
   * Set weights from an array.
   */
  setWeights(weights: Float32Array): void {
    if (weights.length !== this._weights.length) {
      throw new Error(
        `Weight count mismatch: expected ${this._weights.length}, got ${weights.length}`
      );
    }
    for (let i = 0; i < weights.length; i++) {
      this._weights[i] = weights[i];
    }
  }

  /**
   * Clone this model (independent copy of weights).
   */
  clone(): LinearModel {
    const cloned = new LinearModel({ featureCount: this.featureCount });
    cloned.setWeights(this._weights);
    return cloned;
  }

  /**
   * Add a delta (element-wise addition of weight updates).
   * Used in gradient descent: w_new = w_old + delta
   */
  addDelta(delta: Float32Array): void {
    if (delta.length !== this._weights.length) {
      throw new Error(
        `Delta size mismatch: expected ${this._weights.length}, got ${delta.length}`
      );
    }
    for (let i = 0; i < this._weights.length; i++) {
      this._weights[i] += delta[i];
    }
  }

  /**
   * Compute difference: this.weights - other.weights
   * Used for delta calculation in FL: delta = local - global
   */
  computeDelta(other: LinearModel): Float32Array {
    if (other.featureCount !== this.featureCount) {
      throw new Error(
        `Feature count mismatch: expected ${this.featureCount}, got ${other.featureCount}`
      );
    }
    const delta = new Float32Array(this._weights.length);
    const otherWeights = other.getWeights();
    for (let i = 0; i < this._weights.length; i++) {
      delta[i] = this._weights[i] - otherWeights[i];
    }
    return delta;
  }

  /**
   * Compute L2 norm of the weight vector.
   * Used for gradient clipping in DP masking.
   */
  l2Norm(): number {
    let sum = 0;
    for (let i = 0; i < this._weights.length; i++) {
      sum += this._weights[i] * this._weights[i];
    }
    return Math.sqrt(sum);
  }
}
