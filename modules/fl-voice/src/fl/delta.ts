/**
 * Weight delta generation for Federated Learning.
 * Computes the difference between local trained weights and global reference weights.
 * 
 * Delta = local_weights - global_weights
 * 
 * This delta is what the server aggregates across clients.
 * The delta is computed BEFORE DP masking (which is applied to the delta).
 * 
 * Ported from delta.dart.
 */

/**
 * DeltaGenerator — computes weight deltas for FL submissions.
 */
export class DeltaGenerator {
  constructor() {
    // Currently no configuration; reserved for future extensions
  }

  /**
   * Compute the delta between local and global weights.
   * 
   * @param localWeights Trained local model weights (from F1.3)
   * @param globalWeights Reference/global weights
   * @returns Float32Array containing the element-wise difference: local - global
   * @throws Error if weight vectors have different lengths
   */
  computeDelta(localWeights: Float32Array, globalWeights: Float32Array): Float32Array {
    if (localWeights.length !== globalWeights.length) {
      throw new Error(
        `Weight count mismatch: local has ${localWeights.length}, global has ${globalWeights.length}`
      );
    }

    const delta = new Float32Array(localWeights.length);
    for (let i = 0; i < localWeights.length; i++) {
      delta[i] = localWeights[i] - globalWeights[i];
    }

    return delta;
  }

  /**
   * Compute delta from model weights directly.
   * Static variant that accepts pre-extracted weight arrays.
   * 
   * @param localWeights Trained local model weights
   * @param globalWeights Reference/global model weights
   * @returns Delta (local - global)
   */
  static compute(localWeights: Float32Array, globalWeights: Float32Array): Float32Array {
    const gen = new DeltaGenerator();
    return gen.computeDelta(localWeights, globalWeights);
  }
}
