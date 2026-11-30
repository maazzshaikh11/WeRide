/**
 * FL aggregation server proxy (Person D).
 * 
 * Handles:
 * - POST /fl/submit: accept client model updates, delegate to FedOpt aggregator
 * - GET /fl/global: return current global weights (F3.3)
 */
import { aggregator } from './fedopt.js';

/**
 * Handle POST /fl/submit — client model update submission (F3.2).
 * 
 * Accepts fl_model_update payload (frozen contract contracts/fl_model_update.json):
 * {
 *   client_id: string (uuid)
 *   round_id: integer >= 0
 *   masked_weights_delta: string (base64-encoded Float32Array)
 *   local_loss: number
 *   sample_count: integer >= 0
 * }
 * 
 * Process:
 * 1. Validate payload structure
 * 2. Decode base64 delta to Float32Array
 * 3. Initialize aggregator model size on first submission
 * 4. Delegate to FedOpt aggregator
 * 5. Return { status, round_id }
 * 
 * @param {Express.Request} req
 * @param {Express.Response} res
 */
// A delta is a small model's weight update. Anything bigger is either a bug or
// an attempt to reshape the global model; both are refused.
const MAX_DELTA_FLOATS = 4096;
const MAX_ABS_WEIGHT = 1e3;

export async function handleFlSubmit(req, res) {
  try {
    const payload = req.body;
    if (!payload || typeof payload !== 'object') {
      return res.status(400).json({ error: 'Invalid payload', message: 'body must be a JSON object' });
    }

    // Step 1: Validate payload structure
    const requiredFields = ['client_id', 'round_id', 'masked_weights_delta', 'local_loss', 'sample_count'];
    for (const field of requiredFields) {
      if (!(field in payload)) {
        return res.status(400).json({
          error: 'Invalid payload',
          message: `Missing required field: ${field}`,
        });
      }
    }

    // Validate field types and constraints
    if (typeof payload.client_id !== 'string') {
      return res.status(400).json({
        error: 'Invalid payload',
        message: 'client_id must be string',
      });
    }

    if (typeof payload.round_id !== 'number' || !Number.isInteger(payload.round_id) || payload.round_id < 0) {
      return res.status(400).json({
        error: 'Invalid payload',
        message: 'round_id must be non-negative integer',
      });
    }

    if (typeof payload.masked_weights_delta !== 'string') {
      return res.status(400).json({
        error: 'Invalid payload',
        message: 'masked_weights_delta must be base64 string',
      });
    }

    if (typeof payload.local_loss !== 'number') {
      return res.status(400).json({
        error: 'Invalid payload',
        message: 'local_loss must be number',
      });
    }

    if (typeof payload.sample_count !== 'number' || !Number.isInteger(payload.sample_count) || payload.sample_count < 0) {
      return res.status(400).json({
        error: 'Invalid payload',
        message: 'sample_count must be non-negative integer',
      });
    }

    // Step 2: Decode base64 delta to Float32Array
    let maskedDelta;
    try {
      const buffer = Buffer.from(payload.masked_weights_delta, 'base64');
      
      // Validate base64 decoded to reasonable size (must be multiple of 4 bytes for Float32Array)
      if (buffer.length === 0 || buffer.length % 4 !== 0) {
        throw new Error('decoded buffer must be non-empty and multiple of 4 bytes');
      }
      
      maskedDelta = new Float32Array(buffer.buffer, buffer.byteOffset, buffer.byteLength / 4);
    } catch {
      return res.status(400).json({
        error: 'Invalid payload',
        message: 'Failed to decode masked_weights_delta',
      });
    }

    // One non-finite or absurd weight would poison the global model forever
    // (the aggregate is applied immediately and never re-derived).
    if (maskedDelta.length === 0 || maskedDelta.length > MAX_DELTA_FLOATS) {
      return res.status(400).json({ error: 'Invalid payload', message: 'delta size out of range' });
    }
    for (let i = 0; i < maskedDelta.length; i += 1) {
      if (!Number.isFinite(maskedDelta[i]) || Math.abs(maskedDelta[i]) > MAX_ABS_WEIGHT) {
        return res.status(400).json({ error: 'Invalid payload', message: 'delta contains an invalid weight' });
      }
    }

    // Step 3: Initialize aggregator model size on first submission
    if (aggregator.globalWeights.length === 0) {
      aggregator.initialize(maskedDelta.length);
    }

    // Step 4: Delegate to FedOpt aggregator
    try {
      aggregator.aggregate([
        {
          clientId: payload.client_id,
          maskedDelta,
          sampleCount: payload.sample_count,
        },
      ]);
    } catch (err) {
      return res.status(400).json({
        error: 'Aggregation failed',
        message: err.message,
      });
    }

    // Step 5: Return { status, round_id }
    res.json({
      status: 'received',
      round_id: payload.round_id,
    });
  } catch (err) {
    console.error('Unexpected error in handleFlSubmit:', err);
    res.status(500).json({
      error: 'Internal server error',
    });
  }
}

/**
 * Handle GET /fl/global — fetch current global weights (F3.3).
 * 
 * Returns current global weights and version from aggregator state.
 * Response shape: { global_weights_version: number, weights: string (base64) }
 * 
 * Process:
 * 1. Get current state from aggregator
 * 2. Encode Float32Array weights to base64
 * 3. Return { global_weights_version, weights }
 * 
 * @param {Express.Request} req
 * @param {Express.Response} res
 */
export async function handleFlGlobal(req, res) {
  try {
    const { globalWeights, globalWeightsVersion } = aggregator.getState();
    
    // Encode Float32Array to base64
    // If uninitialized (length 0), return empty base64 string
    const weightsBase64 = globalWeights.length > 0 
      ? Buffer.from(globalWeights.buffer).toString('base64')
      : '';
    
    res.json({
      global_weights_version: globalWeightsVersion,
      weights: weightsBase64,
    });
  } catch (err) {
    console.error('Unexpected error in handleFlGlobal:', err);
    res.status(500).json({
      error: 'Internal server error',
    });
  }
}
