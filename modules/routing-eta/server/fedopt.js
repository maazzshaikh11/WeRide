/**
 * FedOpt aggregator for FL (Person D).
 * 
 * Maintains current global weights and version.
 * Aggregates client deltas using weighted mean (MVP version).
 * 
 * Full FedOpt (momentum + adaptive per-parameter learning rate) marked [Deferred].
 * 
 * Architecture: Node-native in shared server process (recommended for deploy parity with Person C's server).
 */

/**
 * FedOpt aggregator state.
 * Maintains globalWeights and version in memory across rounds.
 */
export class FedOptAggregator {
  constructor() {
    this.globalWeights = new Float32Array(0); // Empty initially; set by first round or explicit init
    this.globalWeightsVersion = 0;
  }

  /**
   * Initialize aggregator with a model of given size.
   * Sets global weights to zero vector of specified dimension.
   * 
   * @param {number} modelSize Number of parameters in the model
   */
  initialize(modelSize) {
    this.globalWeights = new Float32Array(modelSize);
    this.globalWeightsVersion = 0;
  }

  /**
   * Aggregate client deltas into a new global weights vector.
   * 
   * MVP version: weighted mean by sample_count.
   * Full FedOpt (momentum + adaptive rates) marked [Deferred].
   * 
   * Process:
   * 1. Validate deltas (non-empty, same dimension, positive sample counts)
   * 2. Compute weighted average: sum(delta_i * sampleCount_i) / sum(sampleCount_i)
   * 3. Update globalWeights += weightedAvgDelta (gradient descent)
   * 4. Increment version
   * 5. Return new global weights
   * 
   * @param {Array<{clientId, maskedDelta: Float32Array, sampleCount: number}>} deltas Client deltas to aggregate
   * @param {number} learningRate Learning rate for update (default 0.01)
   * @returns {{globalWeights: Float32Array, globalWeightsVersion: number}} Updated state
   * @throws {Error} On invalid input (empty deltas, dimension mismatch, zero total samples)
   */
  aggregate(deltas, learningRate = 0.01) {
    // Validate input
    if (!deltas || deltas.length === 0) {
      throw new Error('Cannot aggregate: deltas array is empty');
    }

    // Check model size consistency
    const expectedSize = this.globalWeights.length;
    for (const { clientId, maskedDelta, sampleCount } of deltas) {
      if (!maskedDelta || !(maskedDelta instanceof Float32Array)) {
        throw new Error(`Client ${clientId}: maskedDelta must be Float32Array`);
      }
      if (maskedDelta.length !== expectedSize) {
        throw new Error(
          `Client ${clientId}: delta dimension ${maskedDelta.length} does not match model size ${expectedSize}`
        );
      }
      if (typeof sampleCount !== 'number' || sampleCount < 0) {
        throw new Error(`Client ${clientId}: sampleCount must be non-negative number, got ${sampleCount}`);
      }
    }

    // Compute total sample count
    let totalSamples = 0;
    for (const { sampleCount } of deltas) {
      totalSamples += sampleCount;
    }

    if (totalSamples === 0) {
      throw new Error('Cannot aggregate: total sample count is zero');
    }

    // Compute weighted average delta
    const weightedAvgDelta = new Float32Array(expectedSize);
    for (const { maskedDelta, sampleCount } of deltas) {
      const weight = sampleCount / totalSamples;
      for (let i = 0; i < expectedSize; i++) {
        weightedAvgDelta[i] += maskedDelta[i] * weight;
      }
    }

    // Update global weights: w_new = w_old + lr * avg_delta (gradient descent)
    for (let i = 0; i < expectedSize; i++) {
      this.globalWeights[i] += learningRate * weightedAvgDelta[i];
    }

    // Increment version
    this.globalWeightsVersion++;

    return {
      globalWeights: this.globalWeights,
      globalWeightsVersion: this.globalWeightsVersion,
    };
  }

  /**
   * Get current global weights and version.
   * @returns {{globalWeights: Float32Array, globalWeightsVersion: number}}
   */
  getState() {
    return {
      globalWeights: this.globalWeights,
      globalWeightsVersion: this.globalWeightsVersion,
    };
  }

  /**
   * Reset aggregator state (for testing).
   */
  reset() {
    this.globalWeights = new Float32Array(0);
    this.globalWeightsVersion = 0;
  }
}

// Singleton instance for the server
export const aggregator = new FedOptAggregator();
