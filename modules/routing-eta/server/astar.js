// Safety-Weighted A* routing.
// Pure logic — testable without Express.
//
// Graph: adjacency list { node_id: { lat, lng }, edges: { id: [{ to, weight }] } }
// Units: METERS everywhere. Edge weights must be meters; the heuristic is
// haversineMeters. Mixing km weights with the meter heuristic overestimates
// 1000x and voids A* optimality (fixed in Phase 3).
// Heuristic: Haversine straight-line distance (admissible → optimal path)

import { haversineMeters, densifySegment } from './geo.js';
// Re-exported for existing importers (tests import it from here).
export { haversineMeters };

import { v4 as uuidv4 } from 'uuid';
import { extractEtaFeatures, predictEtaWithSource } from './eta_model.js';
import { getRouteProvider, isAbTestEnabled, routeComparisonDiagnostics } from './providers/index.js';
import {
  calculateSafetyScoreForPoints,
  countHazardsNearPoints,
  DEFAULT_HAZARD_RADIUS_M,
} from './safety_score.js';

// Min-heap for A* open set (simple array-based — ponytail: use a real heap if graph is large)
class MinHeap {
  constructor() { this.items = []; }
  push(item, priority) {
    this.items.push({ item, priority });
    this.items.sort((a, b) => a.priority - b.priority); // ponytail: O(n log n) sort, real heap if needed
  }
  pop() { return this.items.shift()?.item; }
  get isEmpty() { return this.items.length === 0; }
}

/**
 * A* search.
 * @param {Object} graph - { nodes: { id: {lat,lng} }, edges: { id: [{to, weight}] } }
 * @param {string} start - node id
 * @param {string} goal - node id
 * @returns { path: [nodeIds], cost: number } or null
 */
export function astar(graph, start, goal) {
  const open = new MinHeap();
  open.push(start, 0);
  const cameFrom = {};
  const gScore = { [start]: 0 };
  const goalNode = graph.nodes[goal];
  if (!goalNode || !graph.nodes[start]) return null;

  // A negative or zero-cost cycle makes `tentative < gScore` always true and the
  // search never ends. The cap bounds it; a real route never needs this many
  // expansions.
  const maxExpansions = Object.keys(graph.nodes).length * 8 + 16;
  let expansions = 0;

  while (!open.isEmpty) {
    if (++expansions > maxExpansions) return null;
    const current = open.pop();
    if (current === goal) {
      // Reconstruct path
      const path = [current];
      let n = current;
      while (cameFrom[n]) { n = cameFrom[n]; path.unshift(n); }
      return { path, cost: gScore[current] };
    }

    for (const edge of (graph.edges[current] || [])) {
      // Skip an edge we cannot cost or reach instead of crashing on undefined.
      if (!Number.isFinite(edge.weight) || edge.weight < 0 || !graph.nodes[edge.to]) continue;
      const tentative = gScore[current] + edge.weight;
      if (tentative < (gScore[edge.to] ?? Infinity)) {
        cameFrom[edge.to] = current;
        gScore[edge.to] = tentative;
        const h = haversineMeters(
          graph.nodes[edge.to].lat, graph.nodes[edge.to].lng,
          goalNode.lat, goalNode.lng
        );
        open.push(edge.to, tentative + h);
      }
    }
  }
  return null;
}

/**
 * Hazard penalty + safety score: single source of truth lives in
 * hazard_penalty.js / safety_score.js. Re-exported here so existing
 * importers (tests) keep working.
 *
 * NOTE: the penalty functions mutate edge weights in place (documented).
 * Clone the graph first (cloneGraph from road_graph.js) when the base
 * graph is shared.
 */
export { applyHazardPenaltiesToGraph as applyHazardPenalties } from './hazard_penalty.js';
export { calculateSafetyScore as routeSafetyScore } from './safety_score.js';

/**
 * Validate route_response against the contract schema (T-03, Phase 1).
 * Ensures mock/real responses are schema-exact.
 */
function validateRouteResponse(payload) {
  const requiredFields = [
    'route_id',
    'path_points',
    'distance_km',
    'eta_minutes',
    'safety_score',
    'recalculated_at_hlc',
  ];

  for (const field of requiredFields) {
    if (!(field in payload)) {
      throw new Error(`Missing required field: ${field}`);
    }
  }

  // Type checks
  if (typeof payload.route_id !== 'string' || !payload.route_id) {
    throw new Error('route_id must be a non-empty string');
  }

  // A route with no geometry is not a route: the app would draw nothing and the
  // contract has no minItems, so this is the only place it can be caught.
  if (!Array.isArray(payload.path_points) || payload.path_points.length < 2) {
    throw new Error('path_points must be an array of at least 2 points');
  }

  for (const point of payload.path_points) {
    if (!Array.isArray(point) || point.length !== 2) {
      throw new Error('Each path_point must be [lat, lng]');
    }
    // Number.isFinite, not typeof: NaN is a "number" and JSON.stringify turns
    // it into null, which breaks the contract silently.
    if (!Number.isFinite(point[0]) || !Number.isFinite(point[1])) {
      throw new Error('path_point coordinates must be finite numbers');
    }
    if (point[0] < -90 || point[0] > 90 || point[1] < -180 || point[1] > 180) {
      throw new Error('path_point coordinates are out of range');
    }
  }

  if (!Number.isFinite(payload.distance_km) || payload.distance_km < 0) {
    throw new Error('distance_km must be a non-negative number');
  }

  if (!Number.isFinite(payload.eta_minutes) || payload.eta_minutes < 0) {
    throw new Error('eta_minutes must be a non-negative number');
  }

  if (
    !Number.isFinite(payload.safety_score) ||
    payload.safety_score < 0 ||
    payload.safety_score > 1
  ) {
    throw new Error('safety_score must be a number in [0, 1]');
  }

  if (typeof payload.recalculated_at_hlc !== 'string' || !payload.recalculated_at_hlc) {
    throw new Error('recalculated_at_hlc must be a non-empty string (HLC timestamp)');
  }
}

// Express handler

/**
 * Generate HLC-format timestamp (physical:counter).
 * 
 * Server is plain Node.js (no TypeScript support).
 * Real HLC is used by the client (TypeScript) when requesting routes.
 * Server generates valid HLC-format timestamps using milliseconds + counter.
 * 
 * Format: "milliseconds:counter" (matches real HLC string format)
 * This ensures response timestamps are valid and comparable.
 */
let _counter = 0;
let _lastPhysical = 0;

/** Monotonic HLC (physical:counter), even if the wall clock steps backwards. */
function generateHlcTimestamp() {
  const now = Date.now();
  if (now > _lastPhysical) {
    _lastPhysical = now;
    _counter = 0;
  } else {
    _counter += 1;
  }
  return `${_lastPhysical}:${_counter}`;
}

/** Most route options returned from POST /route (Mapbox usually offers 2-3). */
export const MAX_ALTERNATIVES = 3;

/**
 * Label options honestly: 'Fastest' only when one option has strictly the lowest
 * duration, 'Safest' only when one has strictly the highest safety score
 * (Safest wins when the same option is both). Everything else is 'Alternative'.
 * With a single option there is nothing to compare, so it is 'Alternative'.
 *
 * @param {Array<{eta_minutes:number, safety_score:number}>} opts
 * @returns {string[]} labels, same order
 */
export function labelAlternatives(opts) {
  const labels = opts.map(() => 'Alternative');
  if (opts.length < 2) return labels;
  const minEta = Math.min(...opts.map((o) => o.eta_minutes));
  const maxSafety = Math.max(...opts.map((o) => o.safety_score));
  const fastest = opts.filter((o) => o.eta_minutes === minEta);
  const safest = opts.filter((o) => o.safety_score === maxSafety);
  if (fastest.length === 1) labels[opts.indexOf(fastest[0])] = 'Fastest';
  if (safest.length === 1) labels[opts.indexOf(safest[0])] = 'Safest';
  return labels;
}

/** Round to 2 decimals (contract-friendly ETA minutes). */
const round2 = (n) => Math.round(n * 100) / 100;
// When a model estimate differs by 2x or more, use this route's own road ETA.
const MODEL_ROAD_MAX_RATIO = 2;

/**
 * Resolve the ETA for a route and record where it came from, without ever
 * combining sources. The primary source is configurable via `priority`
 * ('model' by default — the trained model is the product's ETA estimator;
 * set ETA_PRIORITY=mapbox to prefer Mapbox's live-traffic road duration):
 *   1. the preferred source when genuinely available;
 *   2. the other source when the preferred one is not;
 *   3. the heuristic fallback otherwise.
 * Both real values are preserved in the output (`road_duration_min`,
 * `ml_eta_minutes`) so clients can distinguish road duration from the model.
 *
 * @param {number|null} mapboxDurationMin
 * @param {{eta:number, source:'model'|'heuristic'}} etaResult
 * @param {'model'|'mapbox'} priority
 */
export function resolveEta(mapboxDurationMin, etaResult, priority = 'model') {
  const mapboxOk =
    typeof mapboxDurationMin === 'number' &&
    Number.isFinite(mapboxDurationMin) &&
    mapboxDurationMin > 0;
  const modelOk = !!(etaResult && etaResult.source === 'model');

  const road = mapboxOk ? { road_duration_min: round2(mapboxDurationMin) } : {};
  const ml = modelOk ? { ml_eta_minutes: round2(etaResult.eta) } : {};

  const diverges = mapboxOk && modelOk &&
    (etaResult.eta >= mapboxDurationMin * MODEL_ROAD_MAX_RATIO || mapboxDurationMin >= etaResult.eta * MODEL_ROAD_MAX_RATIO);
  const preferMapbox = priority === 'mapbox' || diverges;
  const chosen = preferMapbox
    ? (mapboxOk ? 'mapbox' : (modelOk ? 'model' : 'heuristic'))
    : (modelOk ? 'model' : (mapboxOk ? 'mapbox' : 'heuristic'));

  if (chosen === 'mapbox') return { eta_minutes: round2(mapboxDurationMin), eta_source: 'mapbox', ...road, ...ml };
  if (chosen === 'model') return { eta_minutes: round2(etaResult.eta), eta_source: 'model', ...road, ...ml };
  return { eta_minutes: etaResult ? etaResult.eta : 0, eta_source: 'heuristic', ...road, ...ml };
}

/** ETA source preference: 'model' (default) or 'mapbox'. */
function etaPriority() {
  return process.env.ETA_PRIORITY === 'mapbox' ? 'mapbox' : 'model';
}

/**
 * Evaluate each candidate route (safety from real hazard exposure, ETA from the
 * Mapbox road duration / ML model) into the `alternatives` array. `chosen` is
 * the already-computed top-level response and is reused verbatim for the first
 * entry (including its eta_source/road_duration_min/ml_eta_minutes).
 */
async function buildAlternatives(chosen, chosenHazardCount, options, hazardsToAvoid, now) {
  const first = {
    route_id: chosen.route_id,
    path_points: chosen.path_points,
    distance_km: chosen.distance_km,
    eta_minutes: chosen.eta_minutes,
    eta_source: chosen.eta_source,
    ...(chosen.road_duration_min != null ? { road_duration_min: chosen.road_duration_min } : {}),
    ...(chosen.ml_eta_minutes != null ? { ml_eta_minutes: chosen.ml_eta_minutes } : {}),
    safety_score: chosen.safety_score,
    hazard_count: chosenHazardCount,
    label: 'Alternative',
    ...(chosen.turn_steps ? { turn_steps: chosen.turn_steps } : {}),
  };
  if (!options || options.length === 0) {
    return [first];
  }
  const rest = await Promise.all(
    options.slice(1).map(async (o) => {
      const features = extractEtaFeatures(
        {
          distance_km: o.distanceKm,
          turn_count: o.turnCount,
          hazard_count: o.conflicts,
          avg_speed_limit: 40,
        },
        now
      );
      const candidateDurationMin =
        typeof o.durationS === 'number' && Number.isFinite(o.durationS) ? o.durationS / 60 : null;
      const eta = resolveEta(candidateDurationMin, await predictEtaWithSource(features), etaPriority());
      return {
        route_id: uuidv4(),
        path_points: o.points.map((p) => [p.lat, p.lng]),
        distance_km: o.distanceKm,
        eta_minutes: eta.eta_minutes,
        eta_source: eta.eta_source,
        ...(eta.road_duration_min != null ? { road_duration_min: eta.road_duration_min } : {}),
        ...(eta.ml_eta_minutes != null ? { ml_eta_minutes: eta.ml_eta_minutes } : {}),
        safety_score: calculateSafetyScoreForPoints(o.points, hazardsToAvoid, DEFAULT_HAZARD_RADIUS_M),
        hazard_count: o.conflicts,
        label: 'Alternative',
        ...(o.steps && o.steps.length > 0 ? { turn_steps: o.steps } : {}),
      };
    })
  );
  const all = [first, ...rest];
  const labels = labelAlternatives(all);
  all.forEach((a, i) => { a.label = labels[i]; });
  return all;
}

// Abuse bounds: a route request is small; reject anything that would make the
// per-request scoring loops (hazards x route points) expensive.
const MAX_AVOID_TYPES = 32;
const MAX_ACTIVE_HAZARDS = 200;
const isGeoPoint = (p) =>
  p != null &&
  typeof p.lat === 'number' && Number.isFinite(p.lat) && p.lat >= -90 && p.lat <= 90 &&
  typeof p.lng === 'number' && Number.isFinite(p.lng) && p.lng >= -180 && p.lng <= 180;

/** How long a route answer is reused (the client's own budget is 30 s). */
export const ROUTE_CACHE_TTL_MS = 60_000;
/** The route cache (origin+destination → the answer). Small and short-lived. */
const ROUTE_CACHE = new Map();
/** Hard cap so a busy day cannot grow the cache without limit. */
export const ROUTE_CACHE_MAX = 500;

/** Test hook: forget every cached route (the cache is module-level). */
export function __resetRouteCache() {
  ROUTE_CACHE.clear();
}

/**
 * In production a straight-line "route" is a fabricated answer, not a degraded
 * one: refuse it unless the operator explicitly opts out (demos/incidents).
 */
export function refuseDegradedRouting(env = process.env) {
  return env.NODE_ENV === 'production' && env.ALLOW_DEGRADED_ROUTE !== '1';
}

export async function handleRoute(req, res) {
  try {
    // Validate required request fields (T-04.2). A missing body is a client
    // error, not a 500.
    const { group_id, origin, destination, avoid_hazard_types, active_hazards } = req.body || {};

    if (!group_id || typeof group_id !== 'string' || group_id.length > 128) {
      return res.status(400).json({ error: 'group_id is required (string)' });
    }

    if (!isGeoPoint(origin)) {
      return res.status(400).json({ error: 'origin must have lat, lng (numbers)' });
    }

    if (!isGeoPoint(destination)) {
      return res.status(400).json({ error: 'destination must have lat, lng (numbers)' });
    }

    if (!Array.isArray(avoid_hazard_types) || avoid_hazard_types.length > MAX_AVOID_TYPES) {
      return res.status(400).json({ error: 'avoid_hazard_types must be an array' });
    }

    if (Array.isArray(active_hazards) && active_hazards.length > MAX_ACTIVE_HAZARDS) {
      return res.status(400).json({ error: 'too many active_hazards' });
    }

    // Optional extension (not in the frozen contract — extra fields tolerated):
    // the client forwards its live hazard clusters so the server can route around them.
    const rawHazards = Array.isArray(active_hazards) ? active_hazards : [];
    const validHazards = rawHazards
      .filter(
        (h) =>
          h != null &&
          typeof h.centroid_lat === 'number' &&
          typeof h.centroid_lng === 'number' &&
          typeof h.hazard_type === 'string'
      )
      // A negative score would invert edge weights (negative edges make A* loop).
      .map((h) => ({ ...h, hazard_score: Math.min(1, Math.max(0, Number(h.hazard_score) || 0)) }));

    // The avoid list is authoritative: empty = avoid nothing; otherwise only
    // the listed hazard types influence routing/scoring.
    const hazardsToAvoid = validHazards.filter((h) =>
      avoid_hazard_types.includes(h.hazard_type)
    );

    // --- request cache -------------------------------------------------------
    // Every /route call is a provider Directions request (Ola in production:
    // 100k calls/month, shared by the whole crew). Two phones asking for the
    // same origin/destination at the same time, or a client retrying, must not
    // burn that quota. The cache is only used when there is no hazard to avoid —
    // a hazard-aware route must never be served stale.
    // (Diagnostics mode is never cached: the A/B block is attached after the
    // cached answer, and it must be present on every response.)
    const cacheKey = hazardsToAvoid.length === 0 && !isAbTestEnabled()
      ? `${origin.lat.toFixed(5)},${origin.lng.toFixed(5)}>${destination.lat.toFixed(5)},${destination.lng.toFixed(5)}`
      : null;
    if (cacheKey) {
      const hit = ROUTE_CACHE.get(cacheKey);
      if (hit && hit.expiresAt > Date.now()) {
        res.json({ ...hit.value, recalculated_at_hlc: generateHlcTimestamp(), route_cache: 'hit' });
        return;
      }
      if (hit) ROUTE_CACHE.delete(cacheKey);
    }
    const rememberRoute = (value) => {
      if (!cacheKey) return;
      // Expired entries are only dropped on a repeat lookup, so without a cap a
      // long-running process grows forever. Sweep, then evict oldest.
      if (ROUTE_CACHE.size >= ROUTE_CACHE_MAX) {
        const t = Date.now();
        for (const [k, v] of ROUTE_CACHE) if (v.expiresAt <= t) ROUTE_CACHE.delete(k);
        while (ROUTE_CACHE.size >= ROUTE_CACHE_MAX) {
          ROUTE_CACHE.delete(ROUTE_CACHE.keys().next().value);
        }
      }
      ROUTE_CACHE.set(cacheKey, { value, expiresAt: Date.now() + ROUTE_CACHE_TTL_MS });
    };

    const now = new Date();
    let pathPoints; // [[lat, lng], ...] — contract order
    let scoringPoints; // [{lat, lng}, ...] — dense geometry used for safety/ETA scoring
    let distanceKm;
    let turnCount = 0;
    let hazardCount = 0;
    let turnSteps = []; // maneuver-by-maneuver turn-by-turn list (road mode only)
    let mapboxDurationMin = null; // canonical road-route duration (minutes), when the provider answers

    // --- Option A: provider Directions base route + hazard post-processing ---
    // The primary provider is chosen by env (Mapbox default; ROUTING_PROVIDER=ola).
    const routeProvider = getRouteProvider();
    let roadCandidates = null;
    try {
      roadCandidates = await routeProvider.routes(origin, destination);
    } catch (e) {
      console.warn(`[handleRoute] ${routeProvider.name} request failed, using degraded mode: ${e.message}`);
    }

    // Every route we can offer, best first (the first one is what the top-level
    // fields describe). Evaluated below into `alternatives`.
    let options; // [{ points:[{lat,lng}], distanceKm, turnCount, conflicts }]

    if (roadCandidates && roadCandidates.length > 0) {
      // Post-process: pick the candidate with the fewest hazard conflicts
      // (ties broken by shortest distance). This is "reroute around hazards".
      const scored = roadCandidates.map((c) => ({
        candidate: c,
        conflicts: countHazardsNearPoints(c.points, hazardsToAvoid, DEFAULT_HAZARD_RADIUS_M),
      }));
      scored.sort(
        (a, b) => a.conflicts - b.conflicts || a.candidate.distanceM - b.candidate.distanceM
      );
      const best = scored[0];
      hazardCount = best.conflicts;
      turnCount = best.candidate.turnCount;
      distanceKm = best.candidate.distanceM / 1000;
      pathPoints = best.candidate.points.map((p) => [p.lat, p.lng]);
      scoringPoints = best.candidate.points;
      turnSteps = best.candidate.steps || [];
      mapboxDurationMin =
        Number.isFinite(best.candidate.durationS) && best.candidate.durationS > 0
          ? best.candidate.durationS / 60
          : null;
      options = scored.slice(0, MAX_ALTERNATIVES).map((x) => ({
        points: x.candidate.points,
        distanceKm: x.candidate.distanceM / 1000,
        turnCount: x.candidate.turnCount,
        conflicts: x.conflicts,
        durationS: x.candidate.durationS,
        steps: x.candidate.steps || [],
      }));
    } else {
      // --- Degraded mode: no provider credentials (or provider down). ---
      // Straight-line geometry, but hazard scoring and ETA features are real.
      if (!routeProvider.available()) {
        console.warn(
          `[handleRoute] routing provider '${routeProvider.name}' has no credentials — ` +
            'degraded straight-line routing. See docs/SETUP_CREDENTIALS.md / docs/ROUTING_PROVIDERS.md.'
        );
      }
      if (refuseDegradedRouting()) {
        return res.status(503).json({ error: 'routing provider unavailable' });
      }
      const distanceM = haversineMeters(origin.lat, origin.lng, destination.lat, destination.lng);
      distanceKm = distanceM / 1000;
      pathPoints = [
        [origin.lat, origin.lng],
        [destination.lat, destination.lng],
      ];
      // Densify so hazard exposure is scored along the whole segment,
      // not just at the two endpoints (contract path stays endpoint-to-endpoint).
      scoringPoints = densifySegment(origin, destination, 50);
      // Hazard exposure along the straight line, so safety still reflects reality.
      hazardCount = countHazardsNearPoints(scoringPoints, hazardsToAvoid, DEFAULT_HAZARD_RADIUS_M);
      options = null; // a single option: the response itself
    }

    // Safety score from real exposure along the chosen geometry.
    const safety_score = calculateSafetyScoreForPoints(
      scoringPoints,
      hazardsToAvoid,
      DEFAULT_HAZARD_RADIUS_M
    );

    // ETA. Prefer the provider's real road-route duration; otherwise the ML
    // model's validated prediction; otherwise the heuristic fallback. Sources
    // are never combined. avg_speed_limit has no source (providers don't supply
    // it) — 40 km/h.
    const etaFeatures = extractEtaFeatures(
      {
        distance_km: distanceKm,
        turn_count: turnCount,
        hazard_count: hazardCount,
        avg_speed_limit: 40,
      },
      now
    );
    const eta = resolveEta(mapboxDurationMin, await predictEtaWithSource(etaFeatures), etaPriority());
    const eta_minutes = eta.eta_minutes;

    const recalculated_at_hlc = generateHlcTimestamp();

    const response = {
      route_id: uuidv4(),
      path_points: pathPoints,
      distance_km: distanceKm,
      eta_minutes: eta_minutes,
      // ETA provenance (additive; not part of the frozen 6-field contract):
      // 'mapbox' = real road duration, 'model' = ML prediction, 'heuristic' = fallback.
      eta_source: eta.eta_source,
      ...(eta.road_duration_min != null ? { road_duration_min: eta.road_duration_min } : {}),
      ...(eta.ml_eta_minutes != null ? { ml_eta_minutes: eta.ml_eta_minutes } : {}),
      safety_score: safety_score,
      recalculated_at_hlc: recalculated_at_hlc,
      // Turn-by-turn maneuvers (top-level route only). Absent when the provider
      // was unavailable: callers then show no turn guidance (never a made-up list).
      ...(turnSteps.length > 0 ? { turn_steps: turnSteps } : {}),
    };

    // Additive: up to three real route options for the Plan flow. The first is
    // exactly the route described by the fields above.
    response.alternatives = await buildAlternatives(response, hazardCount, options, hazardsToAvoid, now);

    // Opt-in diagnostics (ROUTING_AB_TEST=true): every provider's own numbers for
    // the SAME origin/destination. It never changes the primary route or its ETA,
    // never averages durations, and never throws (failures are reported ok:false).
    if (isAbTestEnabled()) {
      response.routing_ab = await routeComparisonDiagnostics(
        routeProvider.name,
        roadCandidates,
        origin,
        destination
      );
    }

    // Validate the response against the contract (§6.4)
    validateRouteResponse(response);

    // One line per request: origin → destination, which provider/mode served it
    // and the headline numbers. Past "wrong number on the phone" mysteries took
    // hours for lack of exactly this (coords are the rider's own; server logs only).
    console.log(
      `[handleRoute] ${origin.lat},${origin.lng} -> ${destination.lat},${destination.lng} ` +
        `provider=${routeProvider.name} ` +
        `mode=${roadCandidates && roadCandidates.length > 0 ? `road(${roadCandidates.length})` : 'degraded'} ` +
        `distance_km=${distanceKm.toFixed(2)} eta_min=${Math.round(eta_minutes)} eta_source=${eta.eta_source}`
    );

    rememberRoute(response);
    res.json(response);
  } catch (e) {
    // Never echo internals (messages can carry paths, URLs with tokens, ...).
    console.error(`[handleRoute] failed: ${e && e.name ? e.name : 'Error'}`);
    res.status(500).json({ error: 'internal error' });
  }
}

// Export for testing
export { validateRouteResponse };
