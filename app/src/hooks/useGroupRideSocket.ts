/**
 * useGroupRideSocket — native WebSocket client for the Go realtime gateway
 * (`server/` in this repo). The gateway is NOT Socket.io: it speaks plain
 * RFC 6455 over React Native's built-in `WebSocket`.
 *
 * Wire protocol (server/main.go):
 *   connect : ws://<host>:8080/ws?ride_id=<rideId>&user_id=<userId>&token=<firebase-id-token>
 *   client  -> server : {"ride_id","user_id","lat","lng","bearing"}   (1/s accepted per user)
 *   server  -> client : {"ride_id","timestamp","riders":[{user_id,lat,lng,bearing,updated_at}]}
 *
 * The gateway verifies the Firebase ID token BEFORE the upgrade and rejects the
 * handshake with HTTP 401 when it is missing, expired or belongs to another
 * rider — so the caller must have a live token (see `authToken`).
 *
 * What this hook does:
 *   - owns the socket lifecycle (connect on mount / ride change, close on unmount)
 *   - reconnects with exponential backoff after an unexpected drop
 *   - feeds incoming rider positions into the MapLibre/Ola `ShapeSource` with a
 *     LERP animation, imperatively (setNativeProps) so the map never re-renders
 *
 * Integration points:
 *   - `mapSourceRef` must point at a `MapLibreGL.ShapeSource` that the caller
 *     renders WITHOUT a `shape` prop (this hook owns the shape imperatively).
 *     In MapScreen that is the `rider-markers` source in
 *     src/screens/map/overlays/RiderMarkerOverlay.tsx.
 *   - `sendLocationPing(lat, lng, bearing)` is called by the ride's own
 *     location listener (the EKF-verified position), not by this hook.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import type { ShapeSourceRef } from '@maplibre/maplibre-react-native';
import { WS_GATEWAY_BASE_URL } from '../services/endpoints';
import { mark } from '@tracking/debugTrace';

/** One rider as sent by the gateway. */
export type GroupRider = {
  user_id: string;
  lat: number;
  lng: number;
  bearing: number;
  updated_at?: string;
};

/** The gateway's unified room snapshot. */
export type GroupLocationUpdate = {
  ride_id: string;
  timestamp: string;
  riders: GroupRider[];
};

/** A rider's position as it is being animated on the map. */
type TrackedRider = {
  /** Where the rider is right now (what the map shows). */
  lat: number;
  lng: number;
  /** Where the rider is heading (the server's latest sample). */
  targetLat: number;
  targetLng: number;
  bearing: number;
  /** The envelope sample this rider came from (live data, never invented). */
  rider: GroupRider;
};

/** setNativeProps on ShapeSource is typed for a JSON string; the runtime accepts the object. */
type ShapeSourceLike = { setNativeProps: (props: { id?: string; shape?: unknown }) => void };

export type UseGroupRideSocketOptions = {
  rideId: string;
  userId: string;
  /** Ref to the ShapeSource that renders the riders. */
  mapSourceRef: RefObject<ShapeSourceRef | null>;
  /** Gateway base URL, e.g. ws://10.0.2.2:8080 */
  baseUrl?: string;
  /** Firebase ID token for the handshake (appended as `token=`). */
  authToken?: string;
  /** Set false to keep the hook dormant (e.g. no ride yet). */
  enabled?: boolean;
  /** How long a rider takes to glide to its new position. */
  lerpMs?: number;
  /** Disable map animation when another renderer owns the source. */
  paintMarkers?: boolean;
  /**
   * Live per-rider metadata merged into the painted feature (avatar icon id,
   * initials, marker colours). Called on every painted frame, so it must be
   * cheap and must never invent data.
   */
  enrich?: (riderId: string, rider: GroupRider) => Record<string, unknown>;
  /** Called once per incoming snapshot (for app-level state, not for the map). */
  onRiders?: (riders: GroupRider[]) => void;
};

export type UseGroupRideSocketResult = {
  /** Send our own position. Returns false when the socket is not open. */
  sendLocationPing: (lat: number, lng: number, bearing: number) => boolean;
  /** True while the socket is OPEN. */
  isConnected: boolean;
  /** Latest snapshot received (for UI that is not the map). */
  riders: GroupRider[];
};

const RECONNECT_BASE_MS = 1000;
const RECONNECT_MAX_MS = 15000;
/** Below this the rider is considered to have arrived (degrees). */
const ARRIVED_EPS = 1e-6;

export function useGroupRideSocket({
  rideId,
  userId,
  mapSourceRef,
  baseUrl = WS_GATEWAY_BASE_URL,
  authToken,
  enabled = true,
  lerpMs = 600,
  paintMarkers = true,
  enrich,
  onRiders,
}: UseGroupRideSocketOptions): UseGroupRideSocketResult {
  const socketRef = useRef<WebSocket | null>(null);
  const reconnectTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const attemptRef = useRef(0);
  const lastPingRef = useRef<{ lat: number; lng: number; bearing: number } | null>(null);
  const trackedRef = useRef(new Map<string, TrackedRider>());
  const frameRef = useRef<number | null>(null);
  const lastFrameAtRef = useRef(0);
  const [isConnected, setIsConnected] = useState(false);
  const [riders, setRiders] = useState<GroupRider[]>([]);

  // Keep the latest callback without re-opening the socket when it changes.
  const onRidersRef = useRef(onRiders);
  onRidersRef.current = onRiders;
  const lerpMsRef = useRef(lerpMs);
  lerpMsRef.current = lerpMs;
  const enrichRef = useRef(enrich);
  enrichRef.current = enrich;

  /** Push the tracked riders into the map source (no React render involved). */
  const pushShape = useCallback(() => {
    const source = mapSourceRef.current as unknown as ShapeSourceLike | null;
    // The source may not be mounted yet (or be a test double): never crash on it.
    if (!source || typeof source.setNativeProps !== 'function') return;
    const features = Array.from(trackedRef.current.entries()).map(([id, r]) => ({
      type: 'Feature' as const,
      id,
      geometry: { type: 'Point' as const, coordinates: [r.lng, r.lat] },
      properties: {
        rider_id: id,
        bearing: r.bearing,
        ...(enrichRef.current ? enrichRef.current(id, r.rider) : {}),
      },
    }));
    source.setNativeProps({ shape: { type: 'FeatureCollection', features } });
  }, [mapSourceRef]);

  /** LERP loop: glide every tracked rider towards its latest sample. */
  const step = useCallback(() => {
    const now = Date.now();
    const dt = Math.max(1, now - lastFrameAtRef.current);
    lastFrameAtRef.current = now;
    // Fraction of the remaining distance covered this frame (dt/lerpMs ≈ 1 → arrive).
    const k = Math.min(1, dt / Math.max(1, lerpMsRef.current));

    let moving = false;
    trackedRef.current.forEach((r) => {
      const dLat = r.targetLat - r.lat;
      const dLng = r.targetLng - r.lng;
      if (Math.abs(dLat) < ARRIVED_EPS && Math.abs(dLng) < ARRIVED_EPS) {
        r.lat = r.targetLat;
        r.lng = r.targetLng;
        return;
      }
      r.lat += dLat * k;
      r.lng += dLng * k;
      moving = true;
    });

    pushShape();
    frameRef.current = moving ? requestAnimationFrame(step) : null;
  }, [pushShape]);

  const ensureAnimating = useCallback(() => {
    if (frameRef.current == null) {
      lastFrameAtRef.current = Date.now();
      frameRef.current = requestAnimationFrame(step);
    }
  }, [step]);

  /** Apply an incoming room snapshot. */
  const applyUpdate = useCallback(
    (update: GroupLocationUpdate) => {
      mark('snapshot-start');
      if (!paintMarkers) {
        // A separate renderer owns the map source: keep the roster and callbacks
        // but do not duplicate interpolation state for every incoming rider.
        const snapshot = update.riders ?? [];
        setRiders(snapshot);
        onRidersRef.current?.(snapshot);
        mark('snapshot-end');
        return;
      }
      const tracked = trackedRef.current;
      const seen = new Set<string>();

      (update.riders ?? []).forEach((rider) => {
        if (!rider?.user_id) return;
        if (!Number.isFinite(rider.lat) || !Number.isFinite(rider.lng)) return;
        seen.add(rider.user_id);
        const existing = tracked.get(rider.user_id);
        if (existing) {
          existing.targetLat = rider.lat;
          existing.targetLng = rider.lng;
          existing.bearing = rider.bearing ?? existing.bearing;
          existing.rider = rider;
        } else {
          // A rider we have not seen before starts at its true position (no slide-in).
          tracked.set(rider.user_id, {
            lat: rider.lat,
            lng: rider.lng,
            targetLat: rider.lat,
            targetLng: rider.lng,
            bearing: rider.bearing ?? 0,
            rider,
          });
        }
      });

      // The gateway only lists connected riders: anything missing has left the room.
      Array.from(tracked.keys()).forEach((id) => {
        if (!seen.has(id)) tracked.delete(id);
      });

      if (paintMarkers) {
        ensureAnimating();
        pushShape();
      }

      const snapshot = update.riders ?? [];
      setRiders(snapshot);
      onRidersRef.current?.(snapshot);
      mark('snapshot-end');
    },
    [ensureAnimating, pushShape, paintMarkers],
  );

  // ---- socket lifecycle -------------------------------------------------
  useEffect(() => {
    if (!enabled || !rideId || !userId) return undefined;

    let disposed = false;
    const tracked = trackedRef.current;
    // The handshake carries the live ride, the live rider and the live ID token.
    const query = [
      `ride_id=${encodeURIComponent(rideId)}`,
      `user_id=${encodeURIComponent(userId)}`,
      authToken ? `token=${encodeURIComponent(authToken)}` : '',
    ]
      .filter(Boolean)
      .join('&');
    const url = `${baseUrl.replace(/\/+$/, '')}/ws?${query}`;

    const scheduleReconnect = () => {
      if (disposed) return;
      if (reconnectTimer.current) clearTimeout(reconnectTimer.current);
      attemptRef.current += 1;
      const delay = Math.min(RECONNECT_MAX_MS, RECONNECT_BASE_MS * 2 ** (attemptRef.current - 1));
      reconnectTimer.current = setTimeout(open, delay);
    };

    const open = () => {
      if (disposed) return;
      const ws = new WebSocket(url);
      socketRef.current = ws;

      ws.onopen = () => {
        attemptRef.current = 0;
        setIsConnected(true);
        // Replay our last known position so the room is complete right away.
        const last = lastPingRef.current;
        if (last) {
          ws.send(
            JSON.stringify({
              ride_id: rideId,
              user_id: userId,
              lat: last.lat,
              lng: last.lng,
              bearing: last.bearing,
            }),
          );
        }
      };

      ws.onmessage = (event) => {
        if (disposed) return;
        try {
          const payload = JSON.parse(String(event.data)) as GroupLocationUpdate;
          if (payload && Array.isArray(payload.riders)) applyUpdate(payload);
        } catch {
          // A malformed frame must not kill the ride.
        }
      };

      ws.onerror = () => {
        // onclose always follows; the reconnect lives there.
      };

      ws.onclose = () => {
        setIsConnected(false);
        if (socketRef.current === ws) socketRef.current = null;
        scheduleReconnect();
      };
    };

    open();

    return () => {
      disposed = true;
      if (reconnectTimer.current) {
        clearTimeout(reconnectTimer.current);
        reconnectTimer.current = null;
      }
      const ws = socketRef.current;
      socketRef.current = null;
      if (ws) {
        // Detach the handlers first: a close must not schedule a reconnect.
        ws.onopen = null;
        ws.onmessage = null;
        ws.onerror = null;
        ws.onclose = null;
        ws.close();
      }
      tracked.clear();
      setRiders([]);
      setIsConnected(false);
    };
  }, [rideId, userId, baseUrl, authToken, enabled, applyUpdate]);

  // Stop the animation loop when the screen goes away.
  useEffect(
    () => () => {
      if (frameRef.current != null) {
        cancelAnimationFrame(frameRef.current);
        frameRef.current = null;
      }
    },
    [],
  );

  const sendLocationPing = useCallback(
    (lat: number, lng: number, bearing: number) => {
      lastPingRef.current = { lat, lng, bearing };
      const ws = socketRef.current;
      if (!ws || ws.readyState !== WebSocket.OPEN) return false;
      ws.send(
        JSON.stringify({
          ride_id: rideId,
          user_id: userId,
          lat,
          lng,
          bearing,
        }),
      );
      return true;
    },
    [rideId, userId],
  );

  return { sendLocationPing, isConnected, riders };
}

export default useGroupRideSocket;
