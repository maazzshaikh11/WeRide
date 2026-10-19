/**
 * FedProx local training loop for Federated Learning.
 * Implements the FedProx algorithm: local_loss(w) + (mu/2) * ||w - w_global||^2
 * 
 * This is CLIENT-SIDE ONLY. Server-side aggregation is a separate task.
 * 
 * Training flow:
 * 1. Start with current model (or initialize)
 * 2. For each epoch:
 *    - Sample a batch from local training data (FlSample)
 *    - Compute local loss + proximal regularization
 *    - Gradient descent: w -= lr * (grad_loss + mu * (w - w_global))
 * 3. Return trained model, final loss, sample count
 * 
 * The proximal term keeps local model close to global/reference model,
 * preventing divergence in non-IID scenarios without requiring explicit averaging.
 * 
 * Ported from fedprox.dart.
 */

import { LinearModel } from './linearModel';
import { FlSample } from './flDataStore';

export interface FedProxParams {
  epochs?: number;
  learningRate?: number;
  mu?: number; // proximal coefficient (FedProx parameter)
  batchSize?: number;
}

/**
 * TrainingResult — outcome of a local training run.
 */
export interface TrainingResult {
  /** Final model weights after training */
  weights: Float32Array;
  /** Final local loss on the training data */
  localLoss: number;
  /** Number of samples used in training */
  sampleCount: number;
}

/**
 * FedProx trainer — local training with proximal regularization.
 */
export class FedProxTrainer {
  readonly epochs: number;
  readonly learningRate: number;
  readonly mu: number;
  readonly batchSize: number;

  constructor(params: FedProxParams = {}) {
    this.epochs = params.epochs ?? 1;
    this.learningRate = params.learningRate ?? 0.01;
    this.mu = params.mu ?? 0.01;
    this.batchSize = params.batchSize ?? 32;
  }

  /**
   * Train a model on local samples using FedProx.
   * 
   * @param model Local model to train (will be modified in place)
   * @param globalWeights Reference/global weights for the proximal term (not modified)
   * @param samples Local training samples
   * @returns TrainingResult with final weights, loss, and sample count
   */
  train(
    model: LinearModel,
    globalWeights: Float32Array,
    samples: FlSample[]
  ): TrainingResult {
    // Validate inputs
    if (samples.length === 0) {
      return {
        weights: model.getWeights(),
        localLoss: 0.0,
        sampleCount: 0,
      };
    }

    if (globalWeights.length !== model.nParams()) {
      throw new Error(
        `Global weight count mismatch: expected ${model.nParams()}, got ${globalWeights.length}`
      );
    }

    // Validate samples
    for (const sample of samples) {
      if (sample.features.length !== model.featureCount) {
        throw new Error(
          `Sample feature count mismatch: expected ${model.featureCount}, got ${sample.features.length}`
        );
      }
    }

    let totalLoss = 0.0;
    let batchCount = 0;

    // Main training loop over epochs
    for (let epoch = 0; epoch < this.epochs; epoch++) {
      // Shuffle samples (simple Fisher-Yates for determinism control)
      const shuffled = this._shuffleSamples(samples, epoch);

      // Mini-batch gradient descent
      for (let i = 0; i < shuffled.length; i += this.batchSize) {
        const batchEnd = Math.min(i + this.batchSize, shuffled.length);
        const batch = shuffled.slice(i, batchEnd);

        // Compute batch gradient
        const gradient = this._computeBatchGradient(model, globalWeights, batch);

        // Gradient descent update
        model.addDelta(this._scaleGradient(gradient, -this.learningRate));

        batchCount++;
      }

      // Compute epoch loss (for monitoring)
      totalLoss = this._computeTotalLoss(model, globalWeights, shuffled);
    }

    return {
      weights: model.getWeights(),
      localLoss: totalLoss / Math.max(batchCount, 1),
      sampleCount: samples.length,
    };
  }

  /**
   * Compute gradient for a batch of samples.
   * Gradient = (local loss gradient) + mu * (weights - global_weights)
   * 
   * For a simple linear model with MSE loss:
   *   grad_loss = (1/N) * sum_i (prediction_i - label_i) * feature_i
   *   grad_prox = mu * (weights - global_weights)
   */
  private _computeBatchGradient(
    model: LinearModel,
    globalWeights: Float32Array,
    batch: FlSample[]
  ): Float32Array {
    const gradient = new Float32Array(model.nParams());

    // Compute local loss gradient (MSE)
    for (const sample of batch) {
      const prediction = model.forward(sample.features);
      const error = prediction - sample.label;

      // Gradient w.r.t. weights: error * feature_i
      for (let i = 0; i < sample.features.length; i++) {
        gradient[i] += error * sample.features[i];
      }
      // Gradient w.r.t. bias: error
      gradient[model.featureCount] += error;
    }

    // Average over batch
    for (let i = 0; i < gradient.length; i++) {
      gradient[i] /= batch.length;
    }

    // Add proximal term: mu * (w - w_global)
    const currentWeights = model.getWeights();
    for (let i = 0; i < gradient.length; i++) {
      gradient[i] += this.mu * (currentWeights[i] - globalWeights[i]);
    }

    return gradient;
  }

  /**
   * Compute total loss (local loss + proximal penalty).
   * Used for monitoring/reporting.
   */
  private _computeTotalLoss(
    model: LinearModel,
    globalWeights: Float32Array,
    samples: FlSample[]
  ): number {
    let localLoss = 0.0;
    const currentWeights = model.getWeights();

    // MSE component
    for (const sample of samples) {
      const prediction = model.forward(sample.features);
      const error = prediction - sample.label;
      localLoss += error * error;
    }
    localLoss /= Math.max(samples.length, 1);

    // Proximal component: (mu/2) * ||w - w_global||^2
    let proxLoss = 0.0;
    for (let i = 0; i < currentWeights.length; i++) {
      const diff = currentWeights[i] - globalWeights[i];
      proxLoss += diff * diff;
    }
    proxLoss = (this.mu / 2.0) * proxLoss;

    return localLoss + proxLoss;
  }

  /**
   * Shuffle samples deterministically (same seed per epoch for reproducibility).
   */
  private _shuffleSamples(samples: FlSample[], seed: number): FlSample[] {
    const shuffled = [...samples];
    let state = seed;

    for (let i = shuffled.length - 1; i > 0; i--) {
      state = (state * 1103515245 + 12345) & 0x7fffffff;
      const j = state % (i + 1);
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }

    return shuffled;
  }

  /**
   * Scale gradient by a scalar (for learning rate application).
   */
  private _scaleGradient(gradient: Float32Array, scale: number): Float32Array {
    const scaled = new Float32Array(gradient.length);
    for (let i = 0; i < gradient.length; i++) {
      scaled[i] = gradient[i] * scale;
    }
    return scaled;
  }
}
