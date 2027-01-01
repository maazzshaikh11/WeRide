/**
 * Route/ETA panel overlay — owned by Person C.
 * Bottom sheet on the map: collapsed shows ETA + distance + safety bar;
 * expanded shows turn list + "Open in Google Maps" deep link.
 * Auto-updates when route_response changes (no manual refresh).
 * "Avoid hazards" toggle.
 *
 * Phase 6: Integrates real Person A (verified_location) and Person B (hazard_cluster) streams.
 * - Origin: the rider's own EKF-verified fix from Person A (via OwnLocationPublisher)
 * - Hazards: Real active clusters from Person B (Firestore listener)
 * - Prevents origin churn: Only recalcs when moved > 100m
 */
import React, { useEffect, useMemo } from 'react';
import MapLibreGL from '@maplibre/maplibre-react-native';

import { ROUTING_BASE_URL } from '@app/services/endpoints';
import { RoutingClient } from '@routing/client/routingClient';
import { useRouteStore } from '@routing/client/routeStore';
import { HazardCluster } from '@app/models/hazardCluster';
import type { RouteResponse } from '@app/models/routeResponse';
import { subscribeToHazardClusters } from '@hazard/services/hazardService';
import { buildRouteLine } from '../live/liveRide';
import { routeStatsOf } from '../../../services/rideService';
import { useRidesStore } from '../../../store/ridesStore';
import { useRidePlanStore } from '@app/store/ridePlanStore';
import { registerToggleAvoidHazards } from './routeControls';
import { createOriginGuard } from '../../../utils/recalcGuard';
import { createOffRouteWatcher, offRouteThresholdM } from '../../../utils/routeProgress';
import { useToastStore } from '../../../store/toastStore';
import { buildRidePins, routeLatLngs } from '../rideGeometry';
import { drawableAlternates, alternateLabel, selectAlternative } from '../../../utils/routeOptions';
import { useTheme } from '../../../theme/ThemeProvider';
import { haversineMeters } from '../../../utils/geoUtils';
import { publishSharedRoute } from '../../../services/sharedRoute';
import { useAppStore } from '../../../store/appStore';

interface Props {
  groupId: string;
}

/** Pin ink on the map: near-white labels / discs and the dark casing tone (demo road: dark casing + accent line). */
const PIN_LIGHT = '#FFFFFF';
/** The destination marker is green (the "arrived" colour), independent of the theme accent. */
const DESTINATION_GREEN = '#1DB954';
const DESTINATION_GREEN_DARK = '#0E7A38';
const NIGHT_CASING = '#050605';

// How far the rider must have walked since the last route before the drawn line
// is refreshed from their new position. Every request costs an Ola Directions
// call, so this is deliberately coarse: the line that matters is re-drawn when
// the rider LEAVES the road (see the off-route watcher below), not every 100 m.
const RECALC_DISTANCE_THRESHOLD_M = 1000;
/** Keep off-route detection available at walking speed; the watcher still
 * requires a sustained deviation outside the GPS accuracy radius. */
const OFF_ROUTE_MIN_SPEED_MPS = 0.5;

/** Did the route really change? (The first/last points and the length are enough.) */
function sameRoutePath(a: number[][] | undefined, b: number[][] | undefined): boolean {
  if (!a?.length || !b?.length) return true;
  if (a.length !== b.length) return false;
  const first = a[0];
  const last = a[a.length - 1];
  const bFirst = b[0];
  const bLast = b[b.length - 1];
  return (
    first[0] === bFirst[0] && first[1] === bFirst[1] &&
    last[0] === bLast[0] && last[1] === bLast[1]
  );
}

export default function RouteOverlay({ groupId }: Props) {
  // Route colours come from the theme: an `ink`-dark casing under a `pri` line
  // (in dark schemes `ink` is light, so the casing falls back to near-black).
  const { colors } = useTheme();
  const ROUTE_COLOR = colors.pri;
  const ROUTE_CASING_COLOR = colors.scheme === 'light' ? colors.ink : NIGHT_CASING;
  const PIN_DARK = ROUTE_CASING_COLOR;
  // Store subscriptions
  const route = useRouteStore((state) => state.route);
  const lastValidLocation = useRouteStore((state) => state.lastValidLocation);
  const activeClusters = useRouteStore((state) => state.activeClusters);
  const avoidHazardTypes = useRouteStore((state) => state.avoidHazardTypes);

  // Ride plan (Create Ride modal) — destination chosen by the user
  const destination = useRidePlanStore((s) => s.destination);
  const planStart = useRidePlanStore((s) => s.start);
  const planStops = useRidePlanStore((s) => s.stops);

  // The ride itself: its saved destination / route are the anchor for Live.
  // The plan-draft store above may already hold ANOTHER ride the rider started
  // planning, so recalcs and the seed below must never use it.
  const ride = useRidesStore((s) => s.rides.find((r) => r.id === groupId) ?? null);
  const userId = useAppStore((s) => s.userId);
  const savedStats = ride ? routeStatsOf(ride) : null;
  // A group selection supersedes requests started before the selection arrived.
  const sharedSelectionRef = React.useRef(false);
  sharedSelectionRef.current = !!savedStats?.selection_id;
  const rideDestination = ride?.ride_plan?.destination ?? null;
  const liveDestination = rideDestination ?? destination;

  const setRoute = useRouteStore((state) => state.setRoute);
  const push = useToastStore((state) => state.push);
  const setActiveClusters = useRouteStore((state) => state.setActiveClusters);
  const setAvoidHazardTypes = useRouteStore((state) => state.setAvoidHazardTypes);
  const setIsLoading = useRouteStore((state) => state.setIsLoading);

  // Live hazard clusters → the shape POST /route expects (C-P0-5).
  const activeHazards = React.useMemo(
    () =>
      activeClusters.map((c) => ({
        centroid_lat: c.centroid_lat,
        centroid_lng: c.centroid_lng,
        hazard_type: c.hazard_type,
        hazard_score: c.hazard_score,
      })),
    [activeClusters]
  );

  // Off-route watcher: "the rider left the road" is the only thing that must
  // trigger a re-route (sustained, so a wrong lane does not).
  const offRouteWatcher = React.useRef(createOffRouteWatcher());
  const offRouteWarned = React.useRef(false);

  // RoutingClient instance
  const clientRef = React.useRef<RoutingClient | null>(null);
  if (!clientRef.current) {
    clientRef.current = new RoutingClient({
      // Platform-aware dev default (see endpoints.ts). Physical devices: set
      // ROUTING_URL (e.g. http://<LAN-IP>:3000) in app/.env.
      baseUrl: ROUTING_BASE_URL,
      onUpdate: (r) => {
        if (sharedSelectionRef.current) return;
        const prev = useRouteStore.getState().route;
        setRoute(r);
        // A route that really changed while riding → say so, the way a navigation
        // app does ("Route updated, 3 min faster").
        if (prev && prev.path_points?.length && !sameRoutePath(prev.path_points, r.path_points)) {
          const faster = (prev.eta_minutes ?? 0) - (r.eta_minutes ?? 0);
          push(
            faster >= 1 ? `Route updated — ${Math.round(faster)} min faster` : 'Route updated — following the new road',
            'info',
          );
        }
      },
    });
  }
  const client = clientRef.current;

  // Reapply a newly selected group route to existing riders and late joiners.
  const appliedSelection = React.useRef('');
  useEffect(() => {
    if (!savedStats?.selection_id || savedStats.path.length < 2) return;
    const key = `${groupId}:${savedStats.selection_id}`;
    if (appliedSelection.current === key) return;
    appliedSelection.current = key;
    sharedSelectionRef.current = true;
    const previous = useRouteStore.getState().route;
    setRoute({
      route_id: savedStats.route_id ?? `${groupId}#shared`,
      path_points: savedStats.path.map((p) => [p.lat, p.lng]),
      distance_km: savedStats.distance_km,
      eta_minutes: savedStats.eta_minutes,
      safety_score: savedStats.safety_score,
      turn_steps: savedStats.turn_steps,
      recalculated_at_hlc: `${Date.now()}:0`,
      alternatives: previous?.alternatives,
    });
  }, [groupId, savedStats, setRoute]);

  const chooseRoute = (id: string) => {
    if (!route) return;
    if (!ride || !userId || ride.created_by !== userId) {
      push('Only the ride organiser can change the group route', 'warn');
      return;
    }
    const selected = selectAlternative(route, id);
    if (selected === route) return;
    void publishSharedRoute(groupId, selected).then(() => {
      sharedSelectionRef.current = true;
      setRoute(selected);
      push('Route shared with the crew', 'info');
    }).catch(() => push('Could not share the route. Check your connection and try again.', 'warn'));
  };

  // Latest route inputs for callbacks that must not re-subscribe on every fix.
  const latestRef = React.useRef({
    origin: null as { lat: number; lng: number } | null,
    destination,
    avoidHazardTypes,
  });
  latestRef.current = {
    origin: lastValidLocation ? { lat: lastValidLocation.lat, lng: lastValidLocation.lng } : null,
    destination,
    avoidHazardTypes,
  };

  // Route origin = the rider's OWN verified fix. MapScreen's OwnLocationPublisher
  // writes it to the route store (the socket never echoes our own fix back, and
  // other riders' fixes must never become our origin).
  // A fix with a huge error radius (cold GPS, cached garbage) must not become
  // a recalc origin: one wild request poisons the displayed route, and with no
  // further movement the poison sticks. The saved route below stays instead.
  const MAX_ORIGIN_ACCURACY_M = 300;
  // Teleport guard (one instance per mounted overlay): a wild fix implying
  // impossible bike speed never becomes a recalc origin — e.g. a stable but
  // wrong fix in the sea would otherwise replace the real road route with a
  // straight-line fallback. The last good route keeps showing until the new
  // area proves stable.
  const originGuard = React.useRef(createOriginGuard());
  const guardSeededForGroup = React.useRef<string | null>(null);
  const lastDestKey = React.useRef<string | null>(null);
  const lastGroupKey = React.useRef<string | null>(null);
  // A new group starts with no route: never draw the previous ride's line, and
  // seed from the saved route so Live shows real data even before a recalc.
  // First mount keeps whatever is already loaded (a fresh launch starts null).
  useEffect(() => {
    if (lastGroupKey.current === null) {
      lastGroupKey.current = groupId;
    } else if (lastGroupKey.current !== groupId) {
      lastGroupKey.current = groupId;
      lastDestKey.current = null;
      if (!savedStats?.selection_id) setRoute(null);
    }
    // Anchor the teleport guard to the route already on screen (or the saved
    // route we are about to seed): a wild first fix must not replace a good
    // road route with a straight-line fallback on mount. Once per group only —
    // mid-ride the guard tracks live origins itself.
    const seedFrom = (p: number[] | undefined): void => {
      if (p && Number.isFinite(p[0]) && Number.isFinite(p[1])) {
        originGuard.current.seed({ lat: p[0], lng: p[1] });
      }
    };
    const maySeedGuard = guardSeededForGroup.current !== groupId;
    if (maySeedGuard) {
      guardSeededForGroup.current = groupId;
      const existing = useRouteStore.getState().route;
      if (existing?.path_points?.length) seedFrom(existing.path_points[0] as number[]);
    }
    if (useRouteStore.getState().route == null && savedStats && savedStats.path.length >= 2) {
      const saved: RouteResponse = {
        route_id: `${groupId}#saved`,
        path_points: savedStats.path.map((p) => [p.lat, p.lng]),
        distance_km: savedStats.distance_km,
        eta_minutes: savedStats.eta_minutes,
        safety_score: savedStats.safety_score,
        recalculated_at_hlc: `${ride?.start_time_ms ?? Date.now()}:0`,
        ...(savedStats.turn_steps && savedStats.turn_steps.length > 0
          ? { turn_steps: savedStats.turn_steps }
          : {}),
      };
      setRoute(saved);
      if (maySeedGuard) seedFrom(saved.path_points[0] as number[]);
    }
  }, [groupId, savedStats, ride, setRoute]);
  useEffect(() => {
    if (sharedSelectionRef.current) {
      const deviated = lastValidLocation && lastValidLocation.speed_mps >= OFF_ROUTE_MIN_SPEED_MPS && offRouteWatcher.current.update(
        useRouteStore.getState().route?.path_points,
        { lat: lastValidLocation.lat, lng: lastValidLocation.lng },
        Date.now(), offRouteThresholdM(lastValidLocation.speed_mps, lastValidLocation.accuracy_m ?? 0),
      );
      if (deviated && !offRouteWarned.current) push('You are off the shared route — return to it safely', 'warn');
      offRouteWarned.current = !!deviated;
      return;
    }
    // No fix yet, or the ride has no destination (nothing to route to).
    if (!lastValidLocation || !liveDestination) return;
    const acc = lastValidLocation.accuracy_m;
    if (Number.isFinite(acc) && acc > MAX_ORIGIN_ACCURACY_M) return;
    const origin = { lat: lastValidLocation.lat, lng: lastValidLocation.lng };
    const destination = liveDestination;

    // New/changed destination → always recompute; the origin-moved gate below
    // would otherwise keep serving a route to the previous destination.
    const destKey = `${destination.lat},${destination.lng}`;
    if (lastDestKey.current !== destKey) {
      const firstDestination = lastDestKey.current === null;
      lastDestKey.current = destKey;
      // The organiser's saved road route is the shared starting plan. Do not
      // immediately replace it with a separately chosen route on every phone;
      // a genuine off-route deviation can still trigger a local recalculation.
      if (firstDestination && (savedStats?.selection_id || useRouteStore.getState().route?.route_id === `${groupId}#saved`)) return;
      // Drop the route to the previous destination so it is neither drawn nor
      // used to frame the camera while the new one is being fetched.
      setRoute(null);
      if (!originGuard.current.allow(origin)) return;
      client.scheduleRecalculation({
        group_id: groupId,
        origin,
        destination,
        avoid_hazard_types: avoidHazardTypes,
        active_hazards: activeHazards,
      }, { force: true });
      return;
    }

    // Same destination. Two cases:
    // 1. The rider LEFT the road (sustained) → re-route from where they are now.
    //    This is the "I took another road and the app never noticed" case.
    // 2. The rider is still on the road → only refresh the line when they have
    //    moved a good way (1 km), because every request costs provider quota.
    // A parked bike jitters 3-6 m, which the deviation gate can read as "left the
    // road" after its 5 s hold — the classic "it rerouted for no reason". Only judge
    // off-route while the rider is actually moving.
    const speedMps = lastValidLocation.speed_mps;
    const moving = typeof speedMps !== 'number' || speedMps >= OFF_ROUTE_MIN_SPEED_MPS;
    const offRoute = moving && offRouteWatcher.current.update(
      useRouteStore.getState().route?.path_points,
      origin,
      Date.now(),
      // B1: the threshold scales with speed and fix accuracy.
      offRouteThresholdM(typeof speedMps === 'number' ? speedMps : 0, lastValidLocation.accuracy_m ?? 0),
    );
    if (!moving) offRouteWatcher.current.reset();
    if (offRoute) {
      client.scheduleRecalculation({
        group_id: groupId,
        origin,
        destination,
        avoid_hazard_types: avoidHazardTypes,
        active_hazards: activeHazards,
      });
      return;
    }
    // A saved route has not gone through RoutingClient yet, so its internal
    // last-origin is empty. Without this guard the next GPS tick immediately
    // requests a new route and discards the shared plan we just kept.
    const currentRoute = useRouteStore.getState().route;
    if (currentRoute?.route_id === `${groupId}#saved`) {
      const start = currentRoute.path_points?.[0];
      if (start && Number.isFinite(start[0]) && Number.isFinite(start[1]) &&
          haversineMeters(start[0], start[1], origin.lat, origin.lng) <= RECALC_DISTANCE_THRESHOLD_M) return;
    }
    if (!originGuard.current.allow(origin)) return;
    client.scheduleOriginRecalcIfMoved(
      origin,
      destination,
      groupId,
      avoidHazardTypes,
      RECALC_DISTANCE_THRESHOLD_M,
      activeHazards
    );
  }, [groupId, client, avoidHazardTypes, activeHazards, lastValidLocation, liveDestination, setRoute]);

  // Phase 6 T-17: Listen to real hazard_cluster stream (Person B).
  // Subscribes once per group; reads current origin/destination from latestRef
  // so a 1 Hz location stream does not tear down the Firestore listener.
  useEffect(() => {
    // Firestore re-emits the whole snapshot on any write; recomputing on identical
    // data was a hidden "it rerouted for no reason" every time a hazard doc changed.
    let lastHazardSig: string | null = null;
    const unsubscribe = subscribeToHazardClusters(groupId, (clusters: HazardCluster[]) => {
      setActiveClusters(clusters);

      const sig = clusters
        .map((c) => `${c.cluster_id}:${c.hazard_type}:${c.status}:${c.hazard_score}`)
        .sort()
        .join('|');
      if (sig === lastHazardSig) return; // nothing actually changed
      lastHazardSig = sig;

      // Trigger recalculation on hazard changes (Phase 6 T-17 marquee test)
      const { origin, destination: dest, avoidHazardTypes: avoid } = latestRef.current;
      if (sharedSelectionRef.current) {
        if (clusters.length > 0) push('Hazards changed — organiser should review the shared route', 'warn');
        return;
      }
      // Same teleport guard: a hazard arrival must not launder a wild origin
      // into a poisoned request.
      if (origin && dest && originGuard.current.allow(origin)) {
        client.scheduleRecalculation({
          group_id: groupId,
          origin,
          destination: dest,
          avoid_hazard_types: avoid,
          active_hazards: clusters.map((c) => ({
            centroid_lat: c.centroid_lat,
            centroid_lng: c.centroid_lng,
            hazard_type: c.hazard_type,
            hazard_score: c.hazard_score,
          })),
        });
      }
    });

    return () => {
      unsubscribe();
    };
  }, [groupId, client, setActiveClusters]);

  // Handle toggle avoid hazards (invoked from MapScreen's RoutePanel via routeControls)
  const handleToggleAvoidHazards = async () => {
    if (sharedSelectionRef.current) {
      push('Review hazards before choosing a new group route', 'warn');
      return;
    }
    if (!lastValidLocation || !destination) return;

    try {
      setIsLoading(true);

      // Toggle between all hazards and none
      const newTypes = avoidHazardTypes.length === 0
        ? ['pothole', 'oil_spill', 'accident', 'debris', 'other']
        : [];

      setAvoidHazardTypes(newTypes);

      // Trigger recalculation with new avoid types
      client.scheduleRecalculation({
        group_id: groupId,
        origin: { lat: lastValidLocation.lat, lng: lastValidLocation.lng },
        destination,
        avoid_hazard_types: newTypes,
        active_hazards: activeHazards,
      });
    } catch (e) {
      console.error('Toggle avoid hazards failed:', e);
    } finally {
      setIsLoading(false);
    }
  };

  // Register the avoid-hazards toggle so MapScreen's RoutePanel can call it.
  useEffect(() => {
    registerToggleAvoidHazards(handleToggleAvoidHazards);
  });

  // Build cumulative geometry once per route, not for every GPS fix.
  const routeLine = useMemo(() => {
    if (!route) return null;
    const points = routeLatLngs(route);
    return buildRouteLine(points.map((p) => [p.lat, p.lng]));
  }, [route]);

  // Keep the entire shared line visible: other riders may be behind this phone.
  const routeGeoJson = useMemo(() => {
    if (!route || !routeLine) return null;
    const pts = routeLine.pts;
    if (pts.length < 2) return null;
    return {
      type: 'Feature' as const,
      properties: { recalculated_at_hlc: route.recalculated_at_hlc },
      geometry: { type: 'LineString' as const, coordinates: pts.map((p) => [p.lng, p.lat]) as [number, number][] },
    };
  }, [route, routeLine]);

  // Start / numbered stops / destination from the ride's saved plan (real data
  // only). Falls back to the plan draft only when the ride itself is missing.
  const pinPlan = useMemo(
    () => ride?.ride_plan ?? { start: planStart, stops: planStops, destination },
    [ride, planStart, planStops, destination],
  );
  const pins = useMemo(
    () =>
      buildRidePins(
        { start: pinPlan.start, stops: pinPlan.stops, destination: pinPlan.destination },
        route,
      ),
    [pinPlan, route],
  );

  // Alternatives are grey; tapping one promotes it to the active local route.
  const altGeoJson = useMemo(() => {
    const alternates = route ? drawableAlternates(route) : [];
    return alternates.length
      ? {
        type: 'FeatureCollection' as const,
        features: alternates.map((a) => ({
          type: 'Feature' as const,
          id: a.route_id,
          properties: {
            route_id: a.route_id,
            label: alternateLabel(a),
          },
          geometry: {
            type: 'LineString' as const,
            coordinates: a.path_points.map(([lat, lng]) => [lng, lat]),
          },
        })),
        }
      : null;
  }, [route]);

  // Draw order = z-order: casing < route < pins < labels.
  return (
    <>
      {altGeoJson && (
        <MapLibreGL.ShapeSource
          id="routeAlternates"
          shape={altGeoJson as any}
          onPress={(e) => {
            const id = (e?.features?.[0]?.properties as { route_id?: string } | undefined)?.route_id;
            if (id) chooseRoute(id);
          }}
        >
          <MapLibreGL.LineLayer
            id="altCasing"
            style={{ lineColor: ROUTE_CASING_COLOR, lineWidth: ['interpolate', ['linear'], ['zoom'], 6, 3, 12, 6, 17, 10], lineCap: 'round', lineJoin: 'round', lineOpacity: 0.5 }}
          />
          <MapLibreGL.LineLayer
            id="altLine"
            aboveLayerID="altCasing"
            style={{
              lineColor: '#9AA0A6',
              lineWidth: ['interpolate', ['linear'], ['zoom'], 6, 2, 12, 4, 17, 7],
              lineCap: 'round',
              lineJoin: 'round',
              lineOpacity: 0.85,
            }}
          />
          <MapLibreGL.SymbolLayer
            id="altLabel"
            style={{
              textField: ['get', 'label'] as any,
              textSize: 11,
              textColor: '#10110E',
              textHaloColor: '#FFFFFF',
              textHaloWidth: 2.5,
              symbolPlacement: 'line-center' as never,
              textAllowOverlap: true,
              textIgnorePlacement: true,
            }}
          />
        </MapLibreGL.ShapeSource>
      )}
      {routeGeoJson && (
        <MapLibreGL.ShapeSource id="routeSource" shape={routeGeoJson as any}>
          <MapLibreGL.LineLayer
            id="routeCasing"
            style={{
              lineColor: ROUTE_CASING_COLOR,
              lineWidth: ['interpolate', ['linear'], ['zoom'], 6, 4, 12, 8, 17, 13],
              lineCap: 'round',
              lineJoin: 'round',
              lineOpacity: 0.9,
            }}
          />
          <MapLibreGL.LineLayer
            id="routeLine"
            aboveLayerID="routeCasing"
            style={{
              lineColor: ROUTE_COLOR,
              lineWidth: ['interpolate', ['linear'], ['zoom'], 6, 2.5, 12, 5, 17, 9],
              lineCap: 'round',
              lineJoin: 'round',
            }}
          />
        </MapLibreGL.ShapeSource>
      )}
      {pins.features.length > 0 && (
        <MapLibreGL.ShapeSource id="ridePinsSource" shape={pins as any}>
          {/* Stops: dark disc, ember ring, number inside */}
          <MapLibreGL.CircleLayer
            id="pinStop"
            filter={['==', ['get', 'kind'], 'stop']}
            style={{
              circleRadius: 10,
              circleColor: PIN_DARK,
              circleStrokeColor: ROUTE_COLOR,
              circleStrokeWidth: 2,
            }}
          />
          <MapLibreGL.SymbolLayer
            id="pinStopNumber"
            filter={['==', ['get', 'kind'], 'stop']}
            style={{
              textField: ['get', 'n'],
              textSize: 11,
              textColor: PIN_LIGHT,
              textFont: ['Gentona Bold', 'Noto Sans Bold'],
              textAllowOverlap: true,
            }}
          />
          {/* Start: white disc, ember ring */}
          <MapLibreGL.CircleLayer
            id="pinStart"
            filter={['==', ['get', 'kind'], 'start']}
            style={{
              circleRadius: 8,
              circleColor: PIN_LIGHT,
              circleStrokeColor: ROUTE_COLOR,
              circleStrokeWidth: 4,
            }}
          />
          {/* Destination: green disc inside a white ring, with a darker green core —
              the "you have arrived" marker (Google shows a green pin here). */}
          <MapLibreGL.CircleLayer
            id="pinEndRing"
            filter={['==', ['get', 'kind'], 'end']}
            style={{ circleRadius: 14, circleColor: PIN_LIGHT }}
          />
          <MapLibreGL.CircleLayer
            id="pinEnd"
            filter={['==', ['get', 'kind'], 'end']}
            style={{ circleRadius: 11, circleColor: DESTINATION_GREEN }}
          />
          <MapLibreGL.CircleLayer
            id="pinEndCore"
            filter={['==', ['get', 'kind'], 'end']}
            style={{ circleRadius: 4.5, circleColor: DESTINATION_GREEN_DARK }}
          />
          <MapLibreGL.SymbolLayer
            id="pinLabels"
            filter={['!=', ['get', 'kind'], 'stop']}
            style={{
              textField: ['get', 'label'],
              textSize: 12,
              textColor: PIN_LIGHT,
              textHaloColor: PIN_DARK,
              textHaloWidth: 1.5,
              textFont: ['Gentona Book', 'Noto Sans Bold'],
              textAnchor: 'top',
              textOffset: [0, 1.4],
              textMaxWidth: 8,
              textOptional: true,
            }}
          />
        </MapLibreGL.ShapeSource>
      )}
    </>
  );
}
