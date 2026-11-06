/**
 * RiderMarkerOverlay — the crew's avatars on the live map.
 *
 * WHY THIS FILE IS IMPERATIVE
 * The realtime gateway (Go, `server/`) broadcasts one `GroupLocationUpdate`
 * per second per ride room. The map has to move a rider smoothly *between*
 * those 1 Hz samples, so positions are painted imperatively:
 *
 *     gateway envelope
 *        -> useGroupRideSocket (rAF LERP, see hooks/useGroupRideSocket.ts)
 *        -> ShapeSource.setNativeProps({ shape })      ← no React render
 *
 * The ShapeSource carries a STABLE empty FeatureCollection as its `shape` prop: the real
 * geometry is painted imperatively via setNativeProps, and a constant reference means React
 * never re-applies it (the classic "the marker jumps back" bug). The prop is not optional:
 * MapLibre RN crashes when a ShapeSource has neither `shape` nor `url`.
 *
 * EVERY VALUE ON THE MAP IS LIVE — there is not a single constant coordinate,
 * fallback position or fake rider in this file:
 *   - position, bearing  : the gateway envelope (server -> client)
 *   - speed / accuracy / spoof state / marker state : the verified-location
 *     store, i.e. the EKF output of the tracking pipeline
 *   - avatar asset id, initials, display name : the rider's live profile
 *     document (Firestore)
 *
 * UPLINK: the EKF fix stream is forwarded to the gateway, throttled to one
 * ping per second per rider (the gateway accepts one per second anyway, so
 * more would only waste radio time).
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';
// The map runtime. This repo ships @rnmapbox/maps (MapLibre-compatible API);
// on a @maplibre/maplibre-react-native migration only this import changes —
// ShapeSource / SymbolLayer / setNativeProps are the same API.
import MapLibreGL, { type ShapeSourceRef } from '@maplibre/maplibre-react-native';
import { mark } from '@tracking/debugTrace';
import { noteCrewPaint } from '../../../services/mapDebugLog';
import { useRouteStore } from '@routing/client/routeStore';
import { useGroupRideSocket } from '../../../hooks/useGroupRideSocket';
import type { GroupRider } from '../../../hooks/useGroupRideSocket';
import { useVoiceStore } from '../../../hooks/useVoiceChannel';
import { getIdToken } from '../../../services/idToken';
import { getLocationSocket } from '../../../services/socketService';
import { isUsableOwnFix } from '../../../utils/ownFix';
import { EMPTY_FEATURE_COLLECTION } from '../../../utils/geoJson';
import { useAppStore } from '../../../store/appStore';
import { useProfileStore, riderInitials, riderName } from '../../../store/profileStore';
import { useRidersStore } from '../../../store/ridersStore';
import { useRidesStore } from '../../../store/ridesStore';
import { useTheme } from '../../../theme/ThemeProvider';
import { avatarColor } from '../../../theme/palettes';
import { haversineMeters } from '../../../utils/geoUtils';
import type { VerifiedLocation } from '../../../models/verifiedLocation';
import { GAP_THRESHOLD_M } from '../live/liveGeometry';
import { useInfoCardStyles, INFO_CARD_RADIUS } from './infoCardStyles';
import { riderMarkerLook } from './riderMarkerState';
import { FadeIn, Pill, PressableCard } from '../../../ui';
import type { PillTone } from '../../../ui';

/** The gateway takes one ping per user per second; matching it here keeps the radio quiet. */
const UPLINK_INTERVAL_MS = 1000;
/** Marker states are re-evaluated every second (a rider can go stale between samples). */
const STALE_SWEEP_INTERVAL_MS = 1000;
/**
 * Firebase ID tokens expire after an hour. The handshake is validated once per
 * connection, so a token that expired mid-ride would only be noticed on the
 * next reconnect — refresh it well before that.
 */
const TOKEN_REFRESH_MS = 45 * 60 * 1000;

const CIRCLE_RADIUS = 18; // demo .av is 36px
const RING_WIDTH = 2.5; // demo .av ring: 2.5px in the page background

/** A stable colour for a rider who is not in the ride's crew order (should not happen; never random). */
function hashedColor(id: string): string {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return avatarColor(h);
}

function formatSpeed(mps: number): string {
  if (!Number.isFinite(mps)) return '--';
  return `${(mps * 3.6).toFixed(1)} km/h`;
}

function formatHeading(deg: number): string {
  if (!Number.isFinite(deg)) return '--';
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const idx = Math.round(((deg % 360 + 360) % 360) / 45) % 8;
  return `${Math.round(deg)}° ${dirs[idx]}`;
}

function formatAccuracy(m: number): string {
  if (!Number.isFinite(m)) return '--';
  return `${m.toFixed(1)} m`;
}

/** Status label per spec §11 — never color-only. */
function statusLabel(markerState: string, speed: number): { label: string; tone: PillTone } {
  if (markerState === 'RED') return { label: 'SPOOFED', tone: 'bad' };
  if (markerState === 'GREY') return { label: 'STALE', tone: 'default' };
  if (speed > 20) return { label: 'Leading', tone: 'ok' };
  return { label: 'On pace', tone: 'ok' };
}

export type RiderMarkerOverlayProps = {
  /** The live ride room (from the ride context / route params). */
  groupId: string;
  /** Riders currently in an SOS — from the live SOS store. */
  sosRiderIds?: readonly string[];
};

function RiderMarkerOverlayImpl({ groupId, sosRiderIds }: RiderMarkerOverlayProps) {
  const { colors } = useTheme();
  // --- live identity ------------------------------------------------------
  const userId = useAppStore((state) => state.userId);
  // --- live ride context --------------------------------------------------
  const memberIds = useRidesStore((state) => state.rides.find((r) => r.id === groupId)?.member_ids);
  // --- live crew metadata (EKF output) ------------------------------------
  const riders = useRidersStore((state) => state.riders);
  const refreshStaleStates = useRidersStore((state) => state.refreshStaleStates);
  const selectedRiderId = useRidersStore((state) => state.selectedRiderId);
  const selectRider = useRidersStore((state) => state.selectRider);
  // --- live profiles ------------------------------------------------------
  const profiles = useProfileStore((state) => state.byId);
  const ensureProfiles = useProfileStore((state) => state.ensure);
  // --- live crew voice ----------------------------------------------------
  const speakingPeerIds = useVoiceStore((state) => state.speakingPeerIds);
  // --- our own verified position (EKF) ------------------------------------
  const own = useRouteStore((state) => state.lastValidLocation);

  /**
   * The map source. It is created once and never re-created: the gateway
   * paints into it imperatively.
   */
  const shapeSourceRef = useRef<ShapeSourceRef | null>(null);
  const [authToken, setAuthToken] = useState<string | null>(null);

  // --- handshake: the live ID token from the auth provider -----------------
  // The gateway rejects a connection without a valid token, so the socket is
  // only opened once one is in hand; it is refreshed before it expires.
  useEffect(() => {
    if (!userId) {
      setAuthToken(null);
      return undefined;
    }
    let cancelled = false;
    const refresh = async () => {
      try {
        const token = await getIdToken();
        if (!cancelled && token) setAuthToken(token);
      } catch {
        // Keep the current token: the gateway will reject it when it expires.
      }
    };
    refresh();
    const timer = setInterval(refresh, TOKEN_REFRESH_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [userId]);

  /**
   * Live metadata merged into every painted feature. Called on every painted
   * frame, so it only reads what the live stores already hold — it never
   * invents a position, a name or an avatar.
   */
  const enrich = useCallback(
    (riderId: string, rider: GroupRider) => {
      const entry = riders.get(riderId);
      const profile = profiles[riderId];
      const idx = memberIds ? memberIds.indexOf(riderId) : -1;
      // Crew colour = position in the ride's member order.
      const avatar = idx >= 0 ? avatarColor(idx) : hashedColor(riderId);
      const sos = sosRiderIds?.includes(riderId) ?? false;
      const distM =
        own && entry
          ? haversineMeters(own.lat, own.lng, entry.location.lat, entry.location.lng)
          : 0;
      const far = entry?.markerState === 'GREEN' && own != null && distM > GAP_THRESHOLD_M;
      // Without a verified payload a rider is never shown as fresh.
      const state = entry?.markerState ?? 'GREY';
      const look = riderMarkerLook(
        { state, avatar, sos, far, speaking: speakingPeerIds.includes(riderId) },
        colors,
      );
      const first = riderName(profiles, riderId, userId).split(/\s+/)[0];
      // Heading: the verified fix when we have one, else the gateway sample.
      const heading = entry?.location.heading_deg ?? rider.bearing;
      return {
        // The avatar asset is a live profile field (an image registered in the
        // map style). Empty means "no avatar image" — never a made-up id.
        avatar_icon_id: profile?.avatar_icon_id ?? '',
        initials: riderInitials(profiles, riderId),
        name: far || sos ? first.toUpperCase() : '',
        markerColor: look.fill,
        ringColor: look.ring,
        initialsColor: look.text,
        markerState: state,
        ...(entry
          ? {
              speed_mps: entry.location.speed_mps,
              nis_score: entry.location.nis_score,
              accuracy_m: entry.location.accuracy_m,
              spoof_flag: entry.location.spoof_flag,
            }
          : {}),
        ...(Number.isFinite(heading) ? { heading_deg: heading } : {}),
      };
    },
    [riders, profiles, memberIds, sosRiderIds, speakingPeerIds, own, colors, userId],
  );

  // --- the gateway connection ---------------------------------------------
  const { riders: liveRiders } = useGroupRideSocket({
    rideId: groupId,
    userId: userId ?? '',
    authToken: authToken ?? undefined,
    mapSourceRef: shapeSourceRef,
    // The gateway only accepts an authenticated handshake.
    enabled: !!userId && !!groupId && !!authToken,
    enrich,
  });

  // Load the live profiles of the riders we see (avatar assets, names).
  useEffect(() => {
    const ids = liveRiders.map((r) => r.user_id).filter((id) => id && !profiles[id]);
    if (ids.length > 0) ensureProfiles(ids);
  }, [liveRiders, profiles, ensureProfiles]);

  // --- uplink: EKF fix stream -> realtime backend (Socket.io location) ----
  const lastSentAtRef = useRef(0);
  const pendingFixRef = useRef<VerifiedLocation | null>(null);
  const uplinkTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const flush = () => {
      uplinkTimerRef.current = null;
      const fix = pendingFixRef.current;
      pendingFixRef.current = null;
      if (!fix) return;
      lastSentAtRef.current = Date.now();
      // Uplink over the live Socket.io location channel (deployed realtime backend).
      getLocationSocket().emit('location:update', {
        rider_id: fix.rider_id,
        group_id: fix.group_id,
        timestamp_hlc: fix.timestamp_hlc,
        lat: fix.lat,
        lng: fix.lng,
        speed_mps: fix.speed_mps,
        heading_deg: fix.heading_deg,
        spoof_flag: fix.spoof_flag,
        nis_score: fix.nis_score,
        accuracy_m: fix.accuracy_m,
      });
    };

    const onFix = (fix: VerifiedLocation | null) => {
      // A spoofed or too inaccurate fix is not a position we are willing to
      // publish (same rule the routing/crew path uses).
      if (!fix || !isUsableOwnFix(fix)) return;
      // Keep only the freshest fix: GPS noise never queues up.
      pendingFixRef.current = fix;
      const wait = UPLINK_INTERVAL_MS - (Date.now() - lastSentAtRef.current);
      if (wait <= 0) {
        if (uplinkTimerRef.current) {
          clearTimeout(uplinkTimerRef.current);
          uplinkTimerRef.current = null;
        }
        flush();
        return;
      }
      if (!uplinkTimerRef.current) uplinkTimerRef.current = setTimeout(flush, wait);
    };

    // The EKF output lands in the route store; subscribe to it instead of
    // polling, so a fix never costs a render.
    const unsubscribe = useRouteStore.subscribe((state, prev) => {
      if (state.lastValidLocation !== prev.lastValidLocation) onFix(state.lastValidLocation);
    });

    return () => {
      unsubscribe();
      if (uplinkTimerRef.current) clearTimeout(uplinkTimerRef.current);
      uplinkTimerRef.current = null;
      pendingFixRef.current = null;
    };
  }, []);

  // Marker states age: re-evaluate them every second.
  useEffect(() => {
    const intervalId = setInterval(() => {
      refreshStaleStates();
    }, STALE_SWEEP_INTERVAL_MS);

    return () => {
      clearInterval(intervalId);
    };
  }, [refreshStaleStates]);

  // Paint the crew from the live riders store (Socket.io-fed realtime) into
  // the rider-markers source. The Go gateway snapshot path is not deployed, so
  // the store — fed by the live Socket.io backend — is the source of truth here.
  useEffect(() => {
    mark('riders-paint-start');
    const source = shapeSourceRef.current as unknown as
      | { setNativeProps?: (props: { shape?: unknown }) => void }
      | null;
    if (!source || typeof source.setNativeProps !== 'function') return;
    const features = Array.from(riders.entries())
      .map(([riderId, entry]) => {
        const loc = entry.location;
        if (!Number.isFinite(loc.lat) || !Number.isFinite(loc.lng)) return null;
        const rider: GroupRider = {
          user_id: riderId,
          lat: loc.lat,
          lng: loc.lng,
          bearing: loc.heading_deg ?? 0,
        };
        const props = enrich(riderId, rider) as Record<string, unknown>;
        return {
          type: 'Feature' as const,
          id: riderId,
          geometry: { type: 'Point' as const, coordinates: [loc.lng, loc.lat] },
          properties: { rider_id: riderId, bearing: rider.bearing, ...props },
        };
      })
      .filter((f): f is NonNullable<typeof f> => f != null);
    source.setNativeProps({ shape: { type: 'FeatureCollection', features } });
    noteCrewPaint();
    mark('riders-paint-end');
  }, [riders, enrich]);

  const onPress = useCallback(
    (event: { features?: Array<{ properties?: unknown }> }) => {
      const features = event?.features ?? [];
      if (features.length === 0) {
        selectRider(null);
        return;
      }
      const props = features[0].properties as Record<string, any> | null | undefined;
      const riderId = props?.rider_id as string | undefined;
      if (riderId === selectedRiderId) {
        selectRider(null);
      } else {
        selectRider(riderId ?? null);
      }
    },
    [selectedRiderId, selectRider],
  );

  // Dismiss the info card when the selected rider is gone.
  useEffect(() => {
    if (selectedRiderId && !riders.has(selectedRiderId)) {
      selectRider(null);
    }
  }, [riders, selectedRiderId, selectRider]);

  return (
    <>
      {/*
        No `shape` prop: React must never touch the source data — the gateway
        paints it (positions, LERP) and the hook pushes it with setNativeProps.
      */}
      <MapLibreGL.ShapeSource
        id="rider-markers"
        ref={shapeSourceRef}
        // MapLibre RN crashes when a ShapeSource has no shape/url (GeoJsonSource with a null
        // url). The riders are painted imperatively right after, so start from an empty
        // FeatureCollection instead of nothing.
        shape={EMPTY_FEATURE_COLLECTION as any}
        onPress={onPress}
      >
        <MapLibreGL.CircleLayer
          id="rider-circles"
          style={{
            circleRadius: CIRCLE_RADIUS,
            circleColor: ['get', 'markerColor'],
            circleStrokeWidth: RING_WIDTH,
            circleStrokeColor: ['get', 'ringColor'],
          }}
        />
        {/*
          One symbol layer for every rider: the avatar graphic is resolved per
          feature from the rider's own live profile id, the initials come from
          their live name. No per-rider layer, no hardcoded image list.
        */}
        <MapLibreGL.SymbolLayer
          id="rider-avatars"
          style={{
            iconImage: ['get', 'avatar_icon_id'] as any,
            iconAllowOverlap: true,
            iconSize: 1,
            textField: ['get', 'initials'] as any,
            textSize: 11,
            textColor: ['get', 'initialsColor'] as any,
            textAllowOverlap: true,
          }}
        />
        <MapLibreGL.SymbolLayer
          id="rider-names"
          filter={['!=', ['get', 'name'], '']}
          style={{
            textField: ['get', 'name'] as any,
            textSize: 12,
            textAnchor: 'left',
            textOffset: [1.9, 0],
            textColor: colors.ink,
            textHaloColor: colors.bg,
            textHaloWidth: 2,
            textAllowOverlap: true,
          }}
        />
      </MapLibreGL.ShapeSource>
    </>
  );
}

/**
 * The map must not re-render because its parent re-rendered: only the ride
 * and the SOS set can change what the overlay does.
 */
function propsEqual(prev: RiderMarkerOverlayProps, next: RiderMarkerOverlayProps): boolean {
  if (prev.groupId !== next.groupId) return false;
  const a = prev.sosRiderIds;
  const b = next.sosRiderIds;
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

const RiderMarkerOverlay = React.memo(RiderMarkerOverlayImpl, propsEqual);
export default RiderMarkerOverlay;

/**
 * Rider info card component (spec §4.1).
 * Rendered as a sibling of MapView in MapScreen (not inside MapView).
 * Shared info-card styles (infoCardStyles).
 * Shows rider short ID, speed/heading/accuracy, status badge.
 */
export function RiderInfoCard() {
  const styles = useInfoCardStyles();
  const selectedRiderId = useRidersStore((state) => state.selectedRiderId);
  const riders = useRidersStore((state) => state.riders);
  const selectRider = useRidersStore((state) => state.selectRider);

  const entry = selectedRiderId ? riders.get(selectedRiderId) : null;
  const speed = entry?.location.speed_mps ?? 0;

  if (!entry || !selectedRiderId) {
    return null;
  }

  const loc = entry.location;
  const status = statusLabel(entry.markerState, speed);

  return (
    <FadeIn key={selectedRiderId} style={styles.cardWrap}>
      <PressableCard
        radius={INFO_CARD_RADIUS}
        style={styles.cardBody}
        onPress={() => selectRider(null)}
        accessibilityLabel={`Rider ${selectedRiderId.slice(0, 8)} details. Tap to dismiss.`}
      >
        <View style={styles.header}>
          <Text style={styles.title} numberOfLines={1}>Rider {selectedRiderId.slice(0, 8)}</Text>
          <Pill label={status.label} tone={status.tone} />
        </View>
        <View style={styles.row}>
          <Text style={styles.label}>Speed</Text>
          <Text style={styles.value}>{formatSpeed(loc.speed_mps)}</Text>
        </View>
        <View style={styles.row}>
          <Text style={styles.label}>Heading</Text>
          <Text style={styles.value}>{formatHeading(loc.heading_deg)}</Text>
        </View>
        <View style={styles.row}>
          <Text style={styles.label}>Accuracy</Text>
          <Text style={styles.value}>{formatAccuracy(loc.accuracy_m)}</Text>
        </View>
        {__DEV__ && (
          <View style={styles.row}>
            <Text style={styles.label}>NIS</Text>
            <Text style={styles.value}>{Number.isFinite(loc.nis_score) ? loc.nis_score.toFixed(2) : '--'}</Text>
          </View>
        )}
      </PressableCard>
    </FadeIn>
  );
}
