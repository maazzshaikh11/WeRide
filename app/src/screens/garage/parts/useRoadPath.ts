/**
 * Rides planned outside the app carry no road geometry (`route_stats.path` is absent), so their
 * card would draw a straight start→destination line. This asks the routing server (Ola-backed)
 * for the real road path once per ride and caches it for the session; until it answers — or if it
 * fails — the caller's fallback points are used, so the card never waits on the network.
 */
import { useEffect, useMemo, useState } from 'react';
import { RoutingClient } from '@routing/client/routingClient';
import type { Ride } from '../../../models/domain';
import { ROUTING_BASE_URL } from '../../../services/endpoints';
import { routeStatsOf } from '../../../services/rideService';
import type { LatLng } from '../../../utils/mapFit';
import { planPointsOf } from '../../../utils/ridePoints';

/** Road paths already fetched this session, by ride id (this client may not write the ride doc). */
const cache = new Map<string, LatLng[]>();
/** Fetches in flight, so a card re-rendering or remounting never double-bills the route quota. */
const inflight = new Map<string, Promise<LatLng[] | null>>();

function roadPathFor(rideId: string, fallback: LatLng[]): Promise<LatLng[] | null> {
  const hit = cache.get(rideId);
  if (hit) return Promise.resolve(hit);
  let pending = inflight.get(rideId);
  if (!pending) {
    pending = new RoutingClient({ baseUrl: ROUTING_BASE_URL })
      .requestRoute({
        group_id: `hero-${rideId}`,
        origin: { lat: fallback[0].lat, lng: fallback[0].lng },
        destination: { lat: fallback[1].lat, lng: fallback[1].lng },
      })
      .then((r) => {
        const path = pathFromRoute(r.path_points);
        if (path.length < 2) return null;
        cache.set(rideId, path);
        return path;
      })
      .catch(() => null)
      .finally(() => inflight.delete(rideId));
    inflight.set(rideId, pending);
  }
  return pending;
}

/** `RouteResponse.path_points` ([lat, lng] pairs) → usable coordinates. */
export function pathFromRoute(points: number[][]): LatLng[] {
  return (points ?? [])
    .map((p) => (Array.isArray(p) && p[0] != null && p[1] != null ? { lat: Number(p[0]), lng: Number(p[1]) } : null))
    // (0,0) is a real place but never on a rider's road: it means a malformed pair reached us.
    .filter((p): p is LatLng => !!p && Number.isFinite(p.lat) && Number.isFinite(p.lng) && !(p.lat === 0 && p.lng === 0));
}

export function useRoadPath(ride: Ride): LatLng[] {
  const fallback = useMemo(() => planPointsOf(ride), [ride]);
  const saved = routeStatsOf(ride)?.path;
  const hasRoad = !!saved && saved.length >= 2;
  const [fetched, setFetched] = useState<LatLng[] | null>(() => cache.get(ride.id) ?? null);
  // Only a bare start→destination pair is a straight line worth replacing.
  const straight = !hasRoad && fallback.length === 2;

  useEffect(() => {
    if (!straight) return;
    let alive = true;
    roadPathFor(ride.id, fallback).then((path) => {
      if (alive && path) setFetched(path);
    });
    return () => {
      alive = false;
    };
  }, [ride.id, straight, fallback]);

  if (hasRoad) return saved!;
  if (straight && fetched) return fetched;
  return fallback;
}
