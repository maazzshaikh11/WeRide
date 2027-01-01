/**
 * Turns the routing server's `alternatives` into the cards on the Plan > Route step. Everything shown is
 * what the server returned (duration, distance, safety score, hazard count); nothing is invented.
 */
import type { RouteAlternative, RouteResponse } from '../models/routeResponse';

export interface RouteOption {
  /** Index into the response's alternatives. */
  index: number;
  alt: RouteAlternative;
  title: string;
  durationMin: number;
  distanceKm: number;
  /** 0..100 */
  safety: number;
  hazardCount: number;
  /** "Passes 2 reported hazards ∙ +7 min" */
  note: string;
  /** Only true for a route that is genuinely the safest, to highlight it. */
  recommended: boolean;
}

/** The options to show: the server's alternatives, or the single top-level route from an older server. */
export function alternativesOf(route: RouteResponse): RouteAlternative[] {
  if (route.alternatives && route.alternatives.length > 0) {
    if (route.alternatives.some((alt) => alt.route_id === route.route_id)) return route.alternatives.slice(0, 3);
    return [{ route_id: route.route_id, path_points: route.path_points, distance_km: route.distance_km,
      eta_minutes: route.eta_minutes, safety_score: route.safety_score, hazard_count: 0,
      label: 'Alternative' as const, turn_steps: route.turn_steps }, ...route.alternatives].slice(0, 3);
  }
  return [
    {
      route_id: route.route_id,
      path_points: route.path_points,
      distance_km: route.distance_km,
      eta_minutes: route.eta_minutes,
      safety_score: route.safety_score,
      hazard_count: 0,
      label: 'Alternative',
    },
  ];
}

export function hazardNote(count: number): string {
  if (count <= 0) return 'No reported hazards on this route';
  return `Passes ${count} reported ${count === 1 ? 'hazard' : 'hazards'}`;
}

export function buildOptions(alts: RouteAlternative[]): RouteOption[] {
  const minEta = Math.min(...alts.map((a) => a.eta_minutes));
  const altCount = alts.filter((a) => a.label === 'Alternative').length;
  let altN = 0;
  return alts.map((alt, index) => {
    const title =
      alts.length === 1 ? 'Your route'
      : alt.label === 'Alternative' ? (altCount > 1 ? `Alternative ${++altN}` : 'Alternative')
      : alt.label;
    const delta = Math.round(alt.eta_minutes - minEta);
    const note = hazardNote(alt.hazard_count) + (delta >= 1 ? ` ∙ +${delta} min` : '');
    return {
      index,
      alt,
      title,
      durationMin: alt.eta_minutes,
      distanceKm: alt.distance_km,
      safety: Math.round(alt.safety_score * 100),
      hazardCount: alt.hazard_count,
      note,
      recommended: alts.length > 1 && alt.label === 'Safest',
    };
  });
}

/** "2h 05" / "58 min" from minutes. */
export function durationLabel(min: number): string {
  const total = Math.max(0, Math.round(min));
  const h = Math.floor(total / 60);
  return h > 0 ? `${h}h ${String(total % 60).padStart(2, '0')}` : `${total} min`;
}


/**
 * B4: which alternatives to DRAW on the map. The first entry is usually the same
 * route as the top-level fields — drawing it twice makes the main line flicker —
 * so a path identical to the main one is skipped. Capped at three.
 */
export function drawableAlternates(route: RouteResponse): RouteAlternative[] {
  const alts = route.alternatives ?? [];
  const same = (a: number[][], b: number[][] | undefined): boolean => {
    if (!b || !b.length || a.length !== b.length) return false;
    const first = a[0];
    const last = a[a.length - 1];
    return first?.[0] === b[0][0] && first?.[1] === b[0][1] && last?.[0] === b[b.length - 1][0] && last?.[1] === b[b.length - 1][1];
  };
  return alts.filter((a) => !same(a.path_points, route.path_points)).slice(0, 3);
}

/** B4: the chip text for an alternative ("Fastest · 24 min"). */
export function alternateLabel(a: RouteAlternative): string {
  const mins = Math.max(1, Math.round(a.eta_minutes));
  return `${a.label} · ${mins} min`;
}

/** Promote a real alternative to the active local route and retain the former route as an option. */
export function selectAlternative(route: RouteResponse, id: string): RouteResponse {
  const selected = route.alternatives?.find((a) => a.route_id === id);
  if (!selected) return route;
  const previous: RouteAlternative = {
    route_id: route.route_id, path_points: route.path_points, distance_km: route.distance_km,
    eta_minutes: route.eta_minutes, safety_score: route.safety_score, hazard_count: 0,
    label: 'Alternative', turn_steps: route.turn_steps,
    eta_source: route.eta_source, road_duration_min: route.road_duration_min, ml_eta_minutes: route.ml_eta_minutes,
  };
  const alternatives = [previous, ...(route.alternatives ?? []).filter((a) => a.route_id !== id && a.route_id !== route.route_id)];
  return {
    ...route, route_id: selected.route_id, path_points: selected.path_points,
    distance_km: selected.distance_km, eta_minutes: selected.eta_minutes,
    safety_score: selected.safety_score, turn_steps: selected.turn_steps,
    eta_source: selected.eta_source, road_duration_min: selected.road_duration_min,
    ml_eta_minutes: selected.ml_eta_minutes, alternatives,
  };
}
