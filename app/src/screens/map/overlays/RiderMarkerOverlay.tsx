/**
 * RiderMarkerOverlay — the crew's avatars on the live map (A4).
 *
 * One ShapeSource, painted imperatively at ≤30 Hz. Each rider is driven by a
 * MotionTrack (first sample: no slide-in; >150 m gap: snap on reconnect) so the
 * marker glides between the 1 Hz store updates instead of jumping.
 *
 * Upright avatar disc + a separate heading arrow (rotated). Z-order within the
 * crew is speaking > others (drawn later). The source paints from the live
 * riders store; the Go-gateway hook is kept for its connection/uplink path but
 * never paints this source (one painter). All marker states, SOS/far/speaking
 * looks, names, profiles and the info card are preserved.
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
import { EMPTY_FEATURE_COLLECTION } from '../../../utils/geoJson';
import { useAppStore } from '../../../store/appStore';
import { useProfileStore, riderInitials, riderName } from '../../../store/profileStore';
import { useRidersStore } from '../../../store/ridersStore';
import { useRidesStore } from '../../../store/ridesStore';
import { useTheme } from '../../../theme/ThemeProvider';
import { riderColor } from '../live/riderColor';
import { haversineMeters } from '../../../utils/geoUtils';
import { snapToRoute } from '../../../utils/routeSnap';
import { preparedRoute } from '../../../utils/routeGeo';
import { alongPoint, cumOf } from '../nav/navPipeline';
import { GAP_THRESHOLD_M } from '../live/liveGeometry';
import { useInfoCardStyles, INFO_CARD_RADIUS } from './infoCardStyles';
import { riderMarkerLook } from './riderMarkerState';
import { FadeIn, Pill, PressableCard } from '../../../ui';
import type { PillTone } from '../../../ui';
import { MotionTrack } from '../nav/motionTrack';
import { routeKey } from '../nav/navState';
import { T } from '../mapTuning';

/** Marker states are re-evaluated every second (a rider can go stale between samples). */
const STALE_SWEEP_INTERVAL_MS = 1000;
/**
 * Firebase ID tokens expire after an hour. The handshake is validated once per
 * connection, so a token that expired mid-ride would only be noticed on the
 * next reconnect — refresh it well before that.
 */
const TOKEN_REFRESH_MS = 45 * 60 * 1000;

const CIRCLE_RADIUS = 15;
const RING_WIDTH = 2.5; // demo .av ring: 2.5px in the page background
const RENDER_INTERVAL_MS = Math.max(16, Math.round(1000 / T.CREW_RENDER_HZ));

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
  const route = useRouteStore((state) => state.route);

  /** The single painter (A4): motionTrack per rider, rendered at ≤30 Hz. */
  const shapeSourceRef = useRef<ShapeSourceRef | null>(null);
  const tracks = useRef(new Map<string, MotionTrack>());
  const lastSampleHlc = useRef(new Map<string, string>());
  const matchedTracks = useRef(new Map<string, boolean>());
  const paintRef = useRef<() => boolean>(() => false);
  const lastPaintedSource = useRef<ShapeSourceRef | null>(null);
  // The gateway hook manages its own connection; it must not paint this source.
  const hookPaintRef = useRef({ setNativeProps: () => {} } as unknown as ShapeSourceRef);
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
      const avatar = riderColor(riderId, memberIds);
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
    mapSourceRef: hookPaintRef as unknown as React.RefObject<ShapeSourceRef | null>,
    paintMarkers: false,
    // The gateway only accepts an authenticated handshake.
    enabled: !!userId && !!groupId && !!authToken,
    enrich,
  });

  // Load the live profiles of the riders we see (avatar assets, names).
  useEffect(() => {
    const ids = new Set<string>(liveRiders.map((r) => r.user_id).filter(Boolean));
    riders.forEach((_e, id) => ids.add(id));
    const missing = Array.from(ids).filter((id) => id && !profiles[id]);
    if (missing.length > 0) ensureProfiles(missing);
  }, [liveRiders, riders, profiles, ensureProfiles]);

  // OwnLocationPublisher sends the filtered fix to the crew.
  // Sending the raw store fix here too makes peers alternate between two
  // different positions with the same timestamp.

  // Marker states age: re-evaluate them every second.
  useEffect(() => {
    const intervalId = setInterval(() => {
      refreshStaleStates();
    }, STALE_SWEEP_INTERVAL_MS);

    return () => {
      clearInterval(intervalId);
    };
  }, [refreshStaleStates]);

  // A4: drive crew through MotionTrack (one ShapeSource, ≤30 Hz). First sample
  // has no slide-in; reconnects snap. Positions come from the live riders store.
  useEffect(() => {
    const now = Date.now();
    const seen = new Set<string>();
    const routeIdentity = routeKey((route?.path_points as Array<[number, number]> | undefined) ?? null);
    riders.forEach((entry, riderId) => {
      const loc = entry.location;
      if (loc.group_id !== groupId || riderId === userId || loc.rider_id === userId ||
        !Number.isFinite(loc.lat) || !Number.isFinite(loc.lng)) return;
      seen.add(riderId);
      const track = tracks.current.get(riderId) ?? new MotionTrack();
      if (!tracks.current.has(riderId)) tracks.current.set(riderId, track);
      const speed = Number.isFinite(loc.speed_mps) ? loc.speed_mps : 0;
      const heading = Number.isFinite(loc.heading_deg) ? loc.heading_deg : 0;
      const hlc = `${entry.location.timestamp_hlc}|${routeIdentity}`;
      // Treat a new HLC / gap as a fresh sample for snap behaviour.
      const lastHlc = lastSampleHlc.current.get(riderId);
      if (lastHlc !== hlc) {
        lastSampleHlc.current.set(riderId, hlc);
        // The sender may have published before its route loaded or against a
        // different route. Match nearby, fresh fixes to the viewer's route as
        // well, but keep distant and unverified riders at their reported place.
        const matched = entry.markerState === 'GREEN'
          ? snapToRoute(route?.path_points as Array<[number, number]> | undefined, loc, loc.accuracy_m)
          : null;
        matchedTracks.current.set(riderId, !!matched);
        track.sample(
          { lat: matched?.lat ?? loc.lat, lng: matched?.lng ?? loc.lng, speed, heading },
          now,
          // Crew avatars interpolate between published (route-snapped) fixes
          // instead of extrapolating ahead of them: extrapolation is along the
          // rider's heading, so on a bend it cut the corner and the avatar drifted
          // off the line (reported from the ride). With no prediction the avatar
          // only ever travels between two on-line points.
          { predMaxM: 0 },
        );
      }
    });
    // Remove tracks for riders that left the room.
    Array.from(tracks.current.keys()).forEach((id) => {
      if (!seen.has(id)) {
        tracks.current.delete(id);
        lastSampleHlc.current.delete(id);
        matchedTracks.current.delete(id);
      }
    });
  }, [riders, groupId, userId, route]);

  useEffect(() => {
    let needsPaint = true;
    paintRef.current = () => {
      const source = shapeSourceRef.current;
      const s = source as unknown as
        | { setNativeProps?: (props: { shape?: unknown }) => void }
        | null;
      if (!s || typeof s.setNativeProps !== 'function') return false;
      const now = Date.now();
      const moving = Array.from(tracks.current.values()).some((track) => track.moving(now));
      if (!needsPaint && !moving && lastPaintedSource.current === source) return false;
      // Paint once after the last moving frame so markers settle at the sample.
      needsPaint = moving;
      lastPaintedSource.current = source;
      const speaking = speakingPeerIds;
      const features = Array.from(riders.entries())
        // A3: the rider's OWN marker is drawn by MapScreen (one avatar, one look).
        // The store echoes our own fix back, which painted a second "MA" dot on top.
        // Two filters: the store key AND the payload's own rider_id. A seed or echo
        // of ourselves under a different key used to paint a second, stale "me".
        .filter(([riderId, entry]) => entry.location.group_id === groupId && riderId !== userId && entry.location.rider_id !== userId)
        .map(([riderId, entry]) => {
          const loc = entry.location;
          if (!Number.isFinite(loc.lat) || !Number.isFinite(loc.lng)) return null;
          const track = tracks.current.get(riderId);
          let pos = track ? track.at(now) : { lat: loc.lat, lng: loc.lng };
          // Linear animation cuts across bends even when both fixes are on the
          // route. Project each animated frame back onto the drawn geometry.
          // Never do this to a stale, unverified, or genuinely off-route fix.
          const path = route?.path_points as Array<[number, number]> | undefined;
          if (entry.markerState === 'GREEN' && matchedTracks.current.get(riderId) && path && path.length >= 2) {
            const projection = preparedRoute(path).index.nearest(pos);
            if (projection) pos = alongPoint(path, cumOf(path), projection.alongM) ?? pos;
          }
          const rider: GroupRider = {
            user_id: riderId,
            lat: pos.lat,
            lng: pos.lng,
            bearing: Number.isFinite(loc.heading_deg) ? loc.heading_deg : 0,
          };
          const props = enrich(riderId, rider) as Record<string, unknown>;
          const isSpeaking = speaking.includes(riderId);
          const heading = Number.isFinite(loc.heading_deg)
            ? loc.heading_deg
            : Number.isFinite((props as any).heading_deg)
              ? (props as any).heading_deg
              : 0;
          return {
            type: 'Feature' as const,
            id: riderId,
            geometry: { type: 'Point' as const, coordinates: [pos.lng, pos.lat] },
            properties: {
              rider_id: riderId,
              bearing: rider.bearing,
              heading_deg: heading,
              speaking: isSpeaking ? 1 : 0,
              z: isSpeaking ? 1 : 0,
              ...props,
            },
          };
        })
        .filter((f): f is NonNullable<typeof f> => f != null);
      // Speaking riders on top (drawn last) to satisfy "speaking > others".
      features.sort((a, b) => (Number(a.properties.speaking) || 0) - (Number(b.properties.speaking) || 0));
      mark('riders-paint-start');
      s.setNativeProps({ shape: { type: 'FeatureCollection', features } });
      noteCrewPaint();
      mark('riders-paint-end');
      return moving;
    };
  }, [riders, enrich, speakingPeerIds, groupId, userId, route]);

  useEffect(() => {
    // Paint changed data once, then schedule frames only while a marker is
    // interpolating. The last frame settles exactly on the latest position.
    if (!paintRef.current()) return undefined;
    const timer = setInterval(() => {
      if (!paintRef.current()) clearInterval(timer);
    }, RENDER_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [riders, enrich, speakingPeerIds, groupId, userId, route]);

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
      <MapLibreGL.ShapeSource
        id="rider-markers"
        ref={shapeSourceRef}
        // Stable initial shape (never re-applied): A4 paints imperatively at ≤30 Hz.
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
            circleSortKey: ['get', 'z'] as any,
          }}
        />
        {/*
          Upright avatar (A4): icon/initials never rotate with heading. The
          heading is shown by a separate arrow layer below.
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
            symbolSortKey: ['get', 'z'] as any,
          }}
        />
        <MapLibreGL.SymbolLayer
          id="rider-headings"
          style={{
            textField: '▲',
            textSize: 10,
            textColor: ['get', 'initialsColor'] as any,
            textRotate: ['get', 'heading_deg'] as any,
            textOffset: [0, -2.1],
            textAnchor: 'center',
            textAllowOverlap: true,
            textIgnorePlacement: true,
            symbolSortKey: ['get', 'z'] as any,
          }}
        />
        <MapLibreGL.SymbolLayer
          id="rider-names"
          minZoomLevel={15}
          filter={['!=', ['get', 'name'], '']}
          style={{
            textField: ['get', 'name'] as any,
            textSize: 12,
            textAnchor: 'left',
            textOffset: [1.6, 0],
            textColor: colors.ink,
            textHaloColor: colors.bg,
            textHaloWidth: 2,
            textAllowOverlap: false,
            symbolSortKey: ['get', 'z'] as any,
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
