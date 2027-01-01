/**
 * ETA Model Inference (Phase 4)
 *
 * Architecture:
 *   Node.js extracts features from route
 *   → HTTP request to Python sidecar
 *   → Python loads LightGBM model, predicts ETA
 *   → Returns prediction to Node
 *   → Fallback: use distance/speed heuristic if sidecar unavailable
 *
 * Features (in order):
 *   distance_km, turn_count, hour_of_day, day_of_week, hazard_count, avg_speed_limit
 *
 * Sidecar runs on 127.0.0.1:5001/predict (Flask)
 * Expected response: { "eta": number }
 *
 * Dev port note: Flask's own default is 5000, but on macOS port 5000 is owned
 * by ControlCenter (AirPlay Receiver), so this project standardises on 5001 for
 * the sidecar. Override both sides with ETA_SIDECAR_URL (Node) / PORT (sidecar).
 */

/**
 * Extract ETA features from route.
 *
 * @param {Object} routeData - { distance_km, ... }
 * @param {Date} currentTime - current time for hour_of_day, day_of_week
 * @returns {Array} feature vector in order: [distance_km, turn_count, hour_of_day, day_of_week, hazard_count, avg_speed_limit]
 */
export function extractEtaFeatures(routeData, currentTime = new Date()) {
  const distance_km = routeData.distance_km || 0;

  // Phase 4 MVP placeholders (deferred to Phase 5+)
  const turn_count = routeData.turn_count || 0;
  const hazard_count = routeData.hazard_count || 0;
  const avg_speed_limit = routeData.avg_speed_limit || 40;

  // Extract from current time
  const hour_of_day = currentTime.getHours();
  const day_of_week = currentTime.getDay();

  // Return feature vector in EXACT order matching:
  // - generate_synthetic_data.py
  // - train_eta.py
  // - sidecar.py /predict
  return [
    distance_km,
    turn_count,
    hour_of_day,
    day_of_week,
    hazard_count,
    avg_speed_limit,
  ];
}

/**
 * Fallback ETA heuristic (if sidecar unavailable).
 *
 * @param {Array} features - from extractEtaFeatures()
 * @returns {number} ETA in minutes
 */
function fallbackEta(features) {
  const [distance_km, turn_count, hour_of_day, day_of_week, hazard_count, avg_speed_limit] = features;

  // Base: distance / speed
  const baseEta = (distance_km / avg_speed_limit) * 60;

  // Adjustments
  const turnPenalty = turn_count * 1.0; // 1 minute per turn
  const hazardPenalty = hazard_count * 0.5; // 30 seconds per hazard
  const peakHours = [8, 9, 10, 17, 18, 19];
  const peakMultiplier = peakHours.includes(hour_of_day) ? 1.1 : 1.0;

  return Math.max(0.5, (baseEta + turnPenalty + hazardPenalty) * peakMultiplier);
}

/**
 * Predict ETA using Python sidecar.
 *
 * Falls back to heuristic if sidecar is unavailable.
 *
 * @param {Array} features - from extractEtaFeatures()
 * @returns {Promise<number>} ETA in minutes
 */
export async function predictEta(features) {
  const { eta } = await predictEtaWithSource(features);
  return eta;
}

/**
 * Result of a prediction: the ETA (minutes) and which path produced it.
 * `source` is 'model' only when a genuine, validated sidecar prediction was
 * received; every failure path yields the heuristic with source 'heuristic'.
 * @typedef {{ eta: number, source: 'model'|'heuristic' }} EtaResult
 */

/**
 * Dev sidecar default. 5001 (not Flask's 5000): macOS AirPlay Receiver owns 5000.
 */
const DEFAULT_SIDECAR_URL = 'http://127.0.0.1:5001';
const SIDECAR_TIMEOUT_MS = 2000;
// The production model was trained on Chicago taxi journeys up to 100 km.
// Tree models cannot extrapolate reliably: a 2,259 km trip returned 48 minutes.
export const MODEL_MAX_DISTANCE_KM = 100;

/**
 * ID token for a private (Cloud Run) sidecar. A local http:// sidecar needs
 * none. Tokens last ~1 h, so cache one per process.
 */
let _sidecarToken = { value: '', expiresAt: 0 };

async function sidecarAuthHeaders(sidecarUrl) {
  if (!sidecarUrl.startsWith('https://')) return {};
  if (_sidecarToken.value && Date.now() < _sidecarToken.expiresAt) {
    return { Authorization: `Bearer ${_sidecarToken.value}` };
  }
  const meta =
    'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/identity' +
    `?audience=${encodeURIComponent(sidecarUrl)}`;
  // Without a deadline this hangs forever when the metadata server is unreachable
  // (any non-GCP host), and /route waits with it.
  const res = await fetch(meta, {
    headers: { 'Metadata-Flavor': 'Google' },
    signal: AbortSignal.timeout(SIDECAR_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`metadata identity returned ${res.status}`);
  const value = await res.text();
  _sidecarToken = { value, expiresAt: Date.now() + 50 * 60 * 1000 };
  return { Authorization: `Bearer ${value}` };
}

/**
 * Predict ETA and report whether it came from the model or the fallback.
 * Never throws: any sidecar failure/timeout/invalid response yields the
 * heuristic with source 'heuristic'.
 *
 * @param {Array} features - from extractEtaFeatures()
 * @returns {Promise<EtaResult>} ETA in minutes plus its source
 */
export async function predictEtaWithSource(features) {
  // Outside the training range, leave a road provider's duration in charge.
  // If there is no road duration, the distance-based fallback stays available.
  if (Number.isFinite(features[0]) && features[0] > MODEL_MAX_DISTANCE_KM) {
    return { eta: fallbackEta(features), source: 'heuristic' };
  }
  // Configurable for prod (sidecar on another host/port); dev default is 5001.
  const sidecarUrl = process.env.ETA_SIDECAR_URL || DEFAULT_SIDECAR_URL;

  let timeoutId;
  try {
    // Token first: the sidecar timeout budget should cover inference only.
    const auth = await sidecarAuthHeaders(sidecarUrl);
    const controller = new AbortController();
    timeoutId = setTimeout(() => controller.abort(), SIDECAR_TIMEOUT_MS);

    // Attempt to call Python sidecar /predict
    const response = await fetch(`${sidecarUrl}/predict`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...auth },
      body: JSON.stringify({
        distance_km: features[0],
        turn_count: features[1],
        hour_of_day: features[2],
        day_of_week: features[3],
        hazard_count: features[4],
        avg_speed_limit: features[5],
      }),
      signal: controller.signal,
    });

    // The timer stays armed through the body read: a sidecar can send headers
    // and then stall the body forever.
    if (!response.ok) {
      console.warn(`ETA sidecar returned ${response.status}, using fallback heuristic`);
      return { eta: fallbackEta(features), source: 'heuristic' };
    }

    const data = await response.json();
    const eta = data?.eta;

    // Validate the response before trusting it.
    if (typeof eta !== 'number' || !Number.isFinite(eta) || eta <= 0) {
      console.warn('Invalid ETA from sidecar, using fallback heuristic');
      return { eta: fallbackEta(features), source: 'heuristic' };
    }

    // Reasonable upper bound: 2 hours for distances under 100km
    if (features[0] < 100 && eta > 120) {
      console.warn('Unreasonable ETA (>2h for short distance), using fallback heuristic');
      return { eta: fallbackEta(features), source: 'heuristic' };
    }

    return { eta, source: 'model' };
  } catch (error) {
    // Sidecar unavailable, network error, timeout, etc.
    if (error.name === 'AbortError') {
      console.warn('ETA sidecar timeout (2s), using fallback heuristic');
    } else {
      console.warn(`ETA sidecar error: ${error.message}, using fallback heuristic`);
    }
    return { eta: fallbackEta(features), source: 'heuristic' };
  } finally {
    clearTimeout(timeoutId);
  }
}
