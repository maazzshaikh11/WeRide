/** route_request / route_response model (§6.4). Published by Person C's REST API. */

export interface RouteRequestHazard {
  centroid_lat: number;
  centroid_lng: number;
  hazard_type: string;
  hazard_score?: number;
}

export interface RouteRequest {
  group_id: string;
  origin: { lat: number; lng: number };
  destination: { lat: number; lng: number };
  avoid_hazard_types: string[];
  /**
   * Optional extension (not in the frozen §6.4 contract): live hazard clusters
   * so the server can route around them. Omitted from the payload when empty.
   */
  active_hazards?: RouteRequestHazard[];
}

/**
 * One turn-by-turn maneuver (server `turn_steps`). Real Mapbox instructions —
 * a coordinate where the rider acts, the instruction sentence, and the segment
 * length/time. Empty/absent means road guidance is unavailable (degraded route):
 * the UI then shows no turn prompts, never an invented one.
 */
export interface TurnStep {
  lat: number;
  lng: number;
  instruction: string;
  /** Segment length, metres. */
  distance: number;
  /** Segment drive time, seconds. */
  driveTime: number;
  /** e.g. 'depart' | 'turn' | 'merge' | 'roundabout' | 'arrive'. */
  maneuverType: string;
  modifier?: string;
  name?: string;
}

/** Where an ETA came from: real Mapbox road duration, the ML model, or the heuristic fallback. */
export type EtaSource = 'mapbox' | 'model' | 'heuristic';

/** One route option from POST /route (`alternatives`; the first is the same route as the top-level fields). */
export interface RouteAlternative {
  route_id: string;
  path_points: number[][];
  distance_km: number;
  eta_minutes: number;
  /** ETA provenance (additive; absent from older servers). */
  eta_source?: EtaSource;
  /** Mapbox road duration in minutes, when that is the source. */
  road_duration_min?: number;
  /** The ML model's prediction in minutes, when it ran (kept distinct from `eta_minutes`). */
  ml_eta_minutes?: number;
  /** 0..1 */
  safety_score: number;
  hazard_count: number;
  /** Only 'Fastest' / 'Safest' when genuinely so, otherwise 'Alternative'. */
  label: 'Fastest' | 'Safest' | 'Alternative';
  turn_steps?: TurnStep[];
}

export interface RouteResponse {
  route_id: string;
  path_points: number[][];
  distance_km: number;
  eta_minutes: number;
  /** ETA provenance (additive): 'mapbox' road duration, 'model' ML, or 'heuristic' fallback. */
  eta_source?: EtaSource;
  /** Mapbox road duration in minutes, when that is the source. */
  road_duration_min?: number;
  /** The ML model's prediction in minutes, when it ran (kept distinct from `eta_minutes`). */
  ml_eta_minutes?: number;
  safety_score: number;
  recalculated_at_hlc: string;
  /** Optional extension: up to three route options (absent from older servers). */
  alternatives?: RouteAlternative[];
  /** Turn-by-turn maneuvers for this route (absent/empty when unavailable). */
  turn_steps?: TurnStep[];
}

/** Parse the additive ETA provenance fields, if present. */
function etaProvenance(j: Record<string, any>): Partial<Pick<RouteResponse, 'eta_source' | 'road_duration_min' | 'ml_eta_minutes'>> {
  const out: Record<string, unknown> = {};
  if (j.eta_source === 'mapbox' || j.eta_source === 'model' || j.eta_source === 'heuristic') {
    out.eta_source = j.eta_source;
  }
  if (Number.isFinite(Number(j.road_duration_min))) out.road_duration_min = Number(j.road_duration_min);
  if (Number.isFinite(Number(j.ml_eta_minutes))) out.ml_eta_minutes = Number(j.ml_eta_minutes);
  return out as ReturnType<typeof etaProvenance>;
}

export function turnStepFromJson(j: Record<string, any>): TurnStep | null {
  const lat = Number(j.lat);
  const lng = Number(j.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return {
    lat,
    lng,
    instruction: typeof j.instruction === 'string' ? j.instruction : '',
    distance: Number(j.distance) || 0,
    driveTime: Number(j.drive_time) || 0,
    maneuverType: typeof j.maneuver_type === 'string' ? j.maneuver_type : 'unknown',
    ...(typeof j.modifier === 'string' && j.modifier ? { modifier: j.modifier } : {}),
    ...(typeof j.name === 'string' && j.name ? { name: j.name } : {}),
  };
}

function turnSteps(j: Record<string, any>): TurnStep[] | undefined {
  if (!Array.isArray(j.turn_steps)) return undefined;
  const steps = j.turn_steps.map(turnStepFromJson).filter((s): s is TurnStep => s != null);
  return steps.length > 0 ? steps : undefined;
}

export function routeAlternativeFromJson(j: Record<string, any>): RouteAlternative {
  const label = j.label === 'Fastest' || j.label === 'Safest' ? j.label : 'Alternative';
  const alt: RouteAlternative = {
    route_id: String(j.route_id),
    path_points: ((j.path_points as any[][]) ?? []).map((p) => p.map(Number)),
    distance_km: Number(j.distance_km),
    eta_minutes: Number(j.eta_minutes),
    ...etaProvenance(j),
    safety_score: Number(j.safety_score),
    hazard_count: Number(j.hazard_count) || 0,
    label,
  };
  const steps = turnSteps(j);
  if (steps) alt.turn_steps = steps;
  return alt;
}

export function routeResponseFromJson(j: Record<string, any>): RouteResponse {
  const alternatives = Array.isArray(j.alternatives)
    ? j.alternatives.filter((a: any) => a && Array.isArray(a.path_points)).map(routeAlternativeFromJson)
    : undefined;
  const res: RouteResponse = {
    route_id: j.route_id,
    path_points: (j.path_points as any[][]).map((p) => p.map(Number)),
    distance_km: Number(j.distance_km),
    eta_minutes: Number(j.eta_minutes),
    ...etaProvenance(j),
    safety_score: Number(j.safety_score),
    recalculated_at_hlc: j.recalculated_at_hlc,
    ...(alternatives && alternatives.length > 0 ? { alternatives } : {}),
  };
  const steps = turnSteps(j);
  if (steps) res.turn_steps = steps;
  return res;
}

export function routeRequestToJson(r: RouteRequest): Record<string, any> {
  const json: Record<string, any> = {
    group_id: r.group_id,
    origin: r.origin,
    destination: r.destination,
    avoid_hazard_types: r.avoid_hazard_types,
  };
  if (r.active_hazards && r.active_hazards.length > 0) {
    json.active_hazards = r.active_hazards;
  }
  return json;
}