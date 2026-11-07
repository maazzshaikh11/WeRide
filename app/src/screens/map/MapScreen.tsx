/**
 * Live Ride screen — demo.html "Road mode", on a real Mapbox map.
 * Layer 0: Mapbox map (dark/light by theme)
 * Layer 1: map overlays (riders, hazards, SOS, route line) + the rider's own avatar,
 *          with a small floating distance label pinned to its RIGHT (distance to the
 *          nearest live crew member, from real verified fixes — nothing simulated)
 * Layer 2: floating UI — header (back, ride name, live pill), one status plate
 *          ("is the group OK?"), side buttons (group, follow/fit),
 *          speed + ETA cluster, and the control keys (SOS hold, Signal, Hazard, Talk).
 *          Signal / Hazard / Route open as sheets.
 *
 * There is no separate crew-ahead/behind panel: the readout belongs next to the avatar.
 *
 * Demo parity (docs/DEMO_PARITY_SPEC.md §3 Live): the plate also shows hazard-ahead, signal-from-the-crew,
 * stop-ahead and rider-no-signal; after passing a hazard the plate is replaced by STILL THERE / GONE;
 * GROUP fits every rider for 7 s; the Talk key is push-to-talk on the crew voice channel; SOS goes through
 * triggerSosFlow; glove mode and units follow the rider's prefs; own fixes and riders feed the ride recorder;
 * own presence is written while live; Stop / Arrive open automatically.
 *
 * Person A/B/C/D functionality fully preserved:
 *  - TrackingService lifecycle (Person A)
 *  - Hazard/SOS Firestore subscriptions (Person B)
 *  - RoutingClient + route store (Person C)
 *  - The screen stays mounted underneath Stop / Arrive (they are pushed on top), so tracking never restarts
 */
import React, { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { View, Text, Linking, ScrollView, Animated, Dimensions, Pressable, StyleSheet } from 'react-native';
import MapLibreGL, { type CameraRef, type CameraStop } from '@maplibre/maplibre-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GOOGLE_MAPS_API_KEY, OLA_MAPS_API_KEY } from '@env';
import { Plate } from '../../ui';
import RiderMarkerOverlay, { RiderInfoCard } from './overlays/RiderMarkerOverlay';
import { extractHlcPhysical } from './overlays/riderMarkerState';
import { HazardOverlayMapLayer, HazardOverlayInfoCard } from './overlays/HazardOverlay';
import { SosOverlayMapLayer, SosOverlayInfoCards, ActiveSos } from './overlays/SosOverlay';
import RouteOverlay from './overlays/RouteOverlay';
import FlStatusOverlay from './overlays/FlStatusOverlay';
import { useAppStore } from '../../store/appStore';
import { useRidersStore } from '../../store/ridersStore';
import { useCrewNoticeStore } from '../../store/crewNoticeStore';
import { useRouteStore } from '@routing/client/routeStore';
import { usePlanDraftStore } from '../../store/planDraftStore';
import { useToastStore } from '../../store/toastStore';
import { onMockLocation } from '../../services/mapDiagnostics';
import { AnnounceState, announcementFor, instructionText, isDeferredStale, speakInstruction } from '../../services/voiceGuidance';
import { riderMarkerLook } from './overlays/riderMarkerState';
import { useStyles, useTheme } from '../../theme/ThemeProvider';
import { getToggleAvoidHazards } from './overlays/routeControls';
import LivePill from '../../components/LivePill';
import ToastContainer from '../../components/ToastContainer';
import NetworkBanner from '../../components/NetworkBanner';
import SignalSheet from '../../components/SignalSheet';
import HazardSheet from '../../components/HazardSheet';
import RouteBottomSheet, { RouteBottomSheetHandle, ROUTE_SHEET_HANDLE_H } from '../../components/RouteBottomSheet';
import RouteDetailsContent from '../../components/RouteDetailsContent';
import SosFab from '../../components/SosFab';
import { googleMapsDeepLink } from '@routing/client/deepLink';
import { GroupService } from '@routing/group/groupService';
import { resolveSos } from '@hazard/services/sosService';
import { logError, warn } from '../../utils/log';
import { resetRideSession } from '../../store/rideSession';
import { useRidePlanStore } from '../../store/ridePlanStore';
import { useRidesStore } from '../../store/ridesStore';
import { useCrewsStore } from '../../store/crewsStore';
import { leadUid } from '../road/parts/members';
import { leaveRoadToRecap } from '../../navigation/rideLifecycle';
import { riderName, useProfileStore } from '../../store/profileStore';
import { usePrefsStore } from '../../store/prefsStore';
import { useStopsStore } from '../../store/stopsStore';
import { Button, Icon, PressableScale, Sheet } from '../../ui';
import { fitPadding, planFitCenter } from '../../utils/mapFit';
import { isStraightLineEstimate, nextTurn, routeProgress } from '../../utils/routeProgress';
import { offScreenChips, riderStrip } from './live/liveGeometry';
import { RiderStrip } from './live/RiderStrip';
import { pushBatch, recordSnap, recordSnapFailure, requestSnap, resetSnapSession, snapDue, snapOffset, snapOffsetAt } from '../../utils/freeSnap';
import { ROUTING_BASE_URL } from '../../services/endpoints';
import { LOCATION_STALE_MS, nextNetworkBanner, NetworkTracker } from '../../utils/networkBanner';
import PermsSheet from '../../sheets/PermsSheet';
import { fitPointsFor, fitSignature } from './rideGeometry';
import { useRouteFit } from './useRouteFit';
import { ControlKey, SideButton, SpeedCluster, Vignettes, clockAfter, useLiveLayout } from './live/LiveChrome';
import TurnGuide from './live/TurnGuide';
import { CONTROL_GAP, HEADER_BAR_H, HEADER_PAD } from './live/liveLayout';
import { hazardName } from './live/liveRide';
import { formatGap, freshRiders, groupSpreadM, liveStatus, nearestRider, staleRider } from './live/liveGeometry';
import { HazardConfirmButtons, TalkPlate } from './live/LiveOverlays';
import { useLiveFlow, FlowStop } from './live/useLiveFlow';
import { endRideForEveryone, endRideForSelf, markStopVisited, startRecorderOnce } from '../../services/rideFlow';
import { rideRecorder } from '../../services/rideRecorder';
import { setPresence } from '../../services/rideService';
import { triggerSosFlow } from '../../services/sosFlowService';
import { toggleMuted, startVoice, useVoiceChannel } from '../../hooks/useVoiceChannel';
import { loadOlaStyle } from '../../services/olaStyle';
import { getMapStyleMode, resolveMapScheme, subscribeMapStyleMode } from '../../services/mapScheme';
import { MAP_DEBUG_LOG, debugSetCamera, exportMapDebugLogs, logCameraEvent, noteMapRender } from '../../services/mapDebugLog';
import { mark } from '@tracking/debugTrace';
import { T } from './mapTuning';
import { CameraController, CameraMode, speedZoom } from './camera/cameraController';
import { flag } from '../../config/mapFlags';
import { followTarget } from './nav/navState';
import { useNavState } from './nav/useNavState';
import { MAP_SIM_ENABLED } from '../../config/simFlag';
import { useDevRideSim } from './sim/useDevRideSim';
import MapMetricsOverlay from './sim/MapMetricsOverlay';
import MapErrorBoundary from './MapErrorBoundary';

// Phase 6 — tracking service wiring (Person A, unchanged)
import { startRideTracking } from '../../services/rideTracking';

// Ola Maps vector styles (Krutrim cloud) replace the Mapbox style URLs. The style is loaded per theme —
// the api_key must ride on every URL inside the style JSON, which loadOlaStyle handles.
const OLA_STYLE_NAMES = {
  dark: 'default-dark-standard',
  light: 'default-light-standard',
} as const;

// Floating-UI footprint the route must stay clear of when the camera frames it. The numbers are height-aware and
// come from liveLayout() (live/liveLayout.ts): the header, status plate, side buttons, cluster and controls below are
// all laid out from them, so a short screen or glove mode changes them in one place.
const NETWORK_BANNER_H = 64;                          // reserved height of the banner (toasts stack below it)
const FOLLOW_ZOOM = T.FOLLOW_ZOOM_FALLBACK; // M1 replaces this with the speed-adaptive table
const FOLLOW_PITCH = T.FOLLOW_PITCH;

/** Awaits `ms` — the pacing gap between the intro's camera moves. */
function intro_wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(() => resolve(), ms));
}
const GROUP_VIEW_MS = T.GROUP_VIEW_MS;                // GROUP button: fit everyone, then follow again
const PRESENCE_MS = 15000;                            // own presence (riding) is refreshed this often while live
const GAP_EVENT_M = 500;                              // the recorded "gap" event starts past this spread
// Status keys that are real events/warnings: their plate stays until it expires.
// Everything else (Riding solo, Finding you, …) is a brief resting heads-up.
const EVENT_STATUS_KEYS = new Set(['sos', 'no-signal', 'hazard', 'signal', 'crew-event', 'stop-ahead', 'rider-no-signal', 'gap']);
// Publish the EKF-filtered verified location (GPS+IMU fusion, NIS anti-spoof).
// Set to true only to bypass fusion for debugging — it publishes the raw
// hardware fix and skips prediction; anti-spoof metadata still comes from the
// EKF update that runs on each fix.
const USE_RAW_GPS = false;

/** Minimal slice of the tab navigator's `navigation` prop that MapScreen uses. */
export interface MapScreenNavigation {
  goBack: () => void;
  navigate?: (name: string, params?: object) => void;
  reset?: (state: { index: number; routes: { name: string; params?: object }[] }) => void;
  canGoBack?: () => boolean;
  isFocused?: () => boolean;
  getParent?: () => { goBack: () => void } | undefined;
}

interface MapScreenProps {
  navigation?: MapScreenNavigation;
  route?: { params?: { groupId?: string } };
}

export default function MapScreen({ navigation, route: navRoute }: MapScreenProps = {}) {
  // MAP_DEBUG_LOG: count this render for the per-second perf stream (no-op in release).
  noteMapRender();
  // No demo fallback: without a real group there is nothing to track.
  // The component renders a "no group selected" placeholder instead.
  const storeGroupId = useAppStore((s) => s.groupId);
  const groupId = navRoute?.params?.groupId ?? storeGroupId;
  const userId = useAppStore((s) => s.userId);
  const riders = useRidersStore((s) => s.riders);
  const connected = useRidersStore((s) => s.connected);
  const lastValidLocation = useRouteStore((s) => s.lastValidLocation);
  const route = useRouteStore((s) => s.route);
  const activeClusters = useRouteStore((s) => s.activeClusters);
  const avoidHazardTypes = useRouteStore((s) => s.avoidHazardTypes);
  const units = usePrefsStore((s) => s.prefs.units);
  const glove = usePrefsStore((s) => s.prefs.glove);
  const ride = useRidesStore((s) => s.rides.find((r) => r.id === groupId) ?? null);
  const profiles = useProfileStore((s) => s.byId);
  const push = useToastStore((s) => s.push);
  // E: a mocked fix is rejected, never fused — tell the rider once.
  useEffect(() => onMockLocation(() => push('Mock location detected: your position is not being shared', 'warn')), [push]);
  const crewNotice = useCrewNoticeStore((s) => s.notice);
  const insets = useSafeAreaInsets();
  const { road, scheme, roadType } = useTheme();
  const layout = useLiveLayout(glove);
  const hudX = layout.sideMargin + layout.gutter;
  // Height of the header + plate block as laid out (it grows if the plate wraps); the side column, banner and toasts hang off it.
  const [topH, setTopH] = useState(0);
  // Ola vector style for the current theme; the MapView renders MapLibre's
  // default style for the moment before this resolves (tiles, not black).
  const [olaStyle, setOlaStyle] = useState<Record<string, unknown> | null>(null);
  const [olaStyleError, setOlaStyleError] = useState<string | null>(null);
  // Auto day/night: the map scheme can differ from the app theme when the rider
  // chooses Auto (local sunrise/sunset), Light or Dark. Re-evaluated once a minute
  // only in Auto, so the map flips at dusk without a timer when it is not needed.
  const [styleMinute, setStyleMinute] = useState(0);
  // The mode can change from Settings while this screen stays mounted: subscribe so
  // the style reloads immediately instead of after the next minute tick.
  const [styleMode, setStyleModeState] = useState(getMapStyleMode());
  useEffect(() => subscribeMapStyleMode(() => setStyleModeState(getMapStyleMode())), []);
  useEffect(() => {
    // One tick a minute: auto mode flips at dusk without a per-frame check, and a
    // mode change made in Settings takes effect on the next render anyway.
    const id = setInterval(() => setStyleMinute((n) => n + 1), 60_000);
    return () => clearInterval(id);
  }, []);
  const mapScheme = useMemo(
    () => resolveMapScheme(styleMode, scheme, new Date(), lastValidLocation),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- styleMinute is the minute clock
    [styleMode, scheme, lastValidLocation?.lat, lastValidLocation?.lng, styleMinute],
  );
  useEffect(() => {
    let alive = true;
    let retry: ReturnType<typeof setTimeout> | null = null;
    let attempt = 0;
    const load = () => {
      mark('style-load-start');
      loadOlaStyle(OLA_STYLE_NAMES[mapScheme], OLA_MAPS_API_KEY)
        .then((s) => {
          mark('style-load-end');
          if (!alive) return;
          setOlaStyle(s);
          setOlaStyleError(null);
          // The style IS the map: MapLibre RN does not fire onDidFinishLoadingMap for a
          // style passed as an object, and mapReady gates the camera (follow + fit).
          // Without this the camera stayed at MapLibre's default world view.
          setMapReady(true);
        })
        .catch((e) => {
          mark('style-load-end');
          if (!alive) return;
          setOlaStyleError(e.message);
          console.error('[map] Ola style load failed:', e.message);
          // A dropped connection would otherwise leave the map on MapLibre's default
          // world view until the screen is reopened: retry twice, 4 s apart.
          if (attempt < 2) {
            attempt += 1;
            retry = setTimeout(load, 4000);
          }
        });
    };
    load();
    return () => {
      alive = false;
      if (retry) clearTimeout(retry);
    };
  }, [mapScheme]);
  const styles = useStyles(({ road: r, roadType: t }) => ({
    container: { flex: 1, backgroundColor: r.bg },
    map: { flex: 1 },
  riderChip: {
    position: 'absolute',
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(16,17,14,0.72)',
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.35)',
  },
  riderChipArrow: { color: '#fff', fontSize: 14, lineHeight: 16 },
  riderChipText: { color: '#fff', fontSize: 10, fontWeight: '700' },
    top: { position: 'absolute', top: 0, left: 0, right: 0, zIndex: 10 },
    headerRow: { height: HEADER_BAR_H, flexDirection: 'row', alignItems: 'center', gap: 10 },
    iconBtn: { width: 44, height: 44, borderRadius: 14, backgroundColor: r.card, borderWidth: 1.5, borderColor: r.line, alignItems: 'center', justifyContent: 'center' },
    titleBox: { flex: 1, minWidth: 0, justifyContent: 'center', paddingHorizontal: 12, height: 44, borderRadius: 14, backgroundColor: r.card, borderWidth: 1.5, borderColor: r.line },
    title: { ...t.h3, fontSize: 16, lineHeight: 20 },
    bannerWrap: { position: 'absolute', left: 0, right: 0, zIndex: 20 },
    turnWrap: { position: 'absolute', left: 0, right: 0, zIndex: 18, alignItems: 'center' },
    sideColumn: { position: 'absolute', zIndex: 30 },
    bottom: { position: 'absolute', left: 0, right: 0, bottom: 0, zIndex: 25 },
    controls: { position: 'absolute', flexDirection: 'row', gap: CONTROL_GAP, zIndex: 25 },
    controlsRow: { flexDirection: 'row', gap: CONTROL_GAP },
    noGroup: { flex: 1, backgroundColor: r.bg, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32, gap: 8 },
    mapError: {position: 'absolute', top: 96, left: 16, right: 16, zIndex: 25, backgroundColor: 'rgba(180,40,40,0.92)', borderRadius: 12, paddingVertical: 10, paddingHorizontal: 12},
    mapErrorText: {color: '#fff', textAlign: 'center', fontSize: 13},
    noGroupTitle: { ...t.h2 },
    noGroupSub: { ...t.body, textAlign: 'center' },
  }));
  const [signalOpen, setSignalOpen] = useState(false);
  const [hazardOpen, setHazardOpen] = useState(false);
  const routeSheetRef = useRef<RouteBottomSheetHandle>(null);
  const [groupView, setGroupView] = useState(false);
  const groupTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Camera: frame the route (Google Maps style); follow the rider only on request.
  const cameraRef = useRef<CameraRef | null>(null);
  /** B3: the MapView ref — `getVisibleBounds` lives here, not on the camera. */
  const mapViewRef = useRef<{ getVisibleBounds?: () => Promise<{ west: number; south: number; east: number; north: number }> } | null>(null);
  const [chipBounds, setChipBounds] = useState<{ west: number; south: number; east: number; north: number } | null>(null);
  /** F2: the pin dropped by a long-press, kept until the screen closes. */
  const [droppedPin, setDroppedPin] = useState<{ lat: number; lng: number } | null>(null);
  const [mapReady, setMapReady] = useState(false);

  /** The single camera writer. It owns the dead-band, the single-flight window
   *  and the mode state; everything below only asks it to move. */
  const controllerRef = useRef<CameraController | null>(null);
  /** A7: the slew-limited follow zoom (ZOOM_TABLE + maneuver boost). */
  const zoomRef = useRef<{ z: number; at: number }>({ z: T.FOLLOW_ZOOM_FALLBACK, at: 0 });
  if (!controllerRef.current) {
    controllerRef.current = new CameraController({
      write: (stop, trigger) => debugSetCamera(cameraRef.current, trigger, stop as CameraStop),
      // Lower third: the rider sits at 36% from the top of the viewport (M1.3).
      height: () => Dimensions.get('window').height,
      onDeferred: (trigger) => mark(`camera-defer:${trigger}`),
      // A7: speed-adaptive zoom, recomputed per follow write (slew-limited there).
      get followZoom() {
        return zoomRef.current.z;
      },
    });
  }
  /** The intro owns the camera; the follow writer must stay out while it does. */
  const introActive = useRef(false);
  /** Tap-to-skip (M1.5): the sequence bails at its next beat. */
  const [introRunning, setIntroRunning] = useState(false);
  const introSkip = useRef(false);
  /** Camera bearing, for the compass button (null = north-up). */
  const [mapHeading, setMapHeading] = useState(0);
  /** Auto-return after a gesture (M1.4): 8 s of no interaction → FOLLOW. */
  const autoReturnTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clearAutoReturn = useCallback(() => {
    if (autoReturnTimer.current) {
      clearTimeout(autoReturnTimer.current);
      autoReturnTimer.current = null;
    }
  }, []);
  const armAutoReturn = useCallback(() => {
    if (autoReturnTimer.current) clearTimeout(autoReturnTimer.current);
    autoReturnTimer.current = setTimeout(() => {
      autoReturnTimer.current = null;
      setFollowPref(true);
      // B3.3: the 8 s window ends the rider focus as well.
      setFocusedRiderId(null);
    }, T.AUTO_RETURN_MS);
  }, []);

  /** Every non-follow write goes through the controller with its mode. */
  const moveCamera = useCallback((stop: CameraStop, trigger: string, mode: CameraMode) => {
    controllerRef.current?.move(stop, { mode, trigger });
  }, []);

  const planStart = useRidePlanStore((s) => s.start);
  const planStops = useRidePlanStore((s) => s.stops);
  const planDestination = useRidePlanStore((s) => s.destination);
  // null = automatic (follow only when there is nothing to frame), else rider's choice.
  const [followPref, setFollowPref] = useState<boolean | null>(null);
  /** B3.3: the rider the camera is following (RIDER_FOCUS). Null = own follow. */
  const [focusedRiderId, setFocusedRiderId] = useState<string | null>(null);

  // UI state
  const [sosEvents, setSosEvents] = useState<ActiveSos[]>([]);
  const [selectedHazard, setSelectedHazard] = useState<any>(null);
  const [networkBanner, setNetworkBanner] = useState<'lost' | 'recovered' | null>(null);
  // Shown when the ride cannot be tracked with the screen off (background location off).
  const [permsOpen, setPermsOpen] = useState(false);
  // Ride name for the header (demo shows "Lonavala Loop", not the group ID).
  const [rideName, setRideName] = useState<string | null>(null);

  const networkRef = useRef<NetworkTracker>({ everConnected: false, prev: null });
  // QA builds only (ENABLE_MAP_SIM=true): drive the real stores so the screen can
  // be exercised without riding.
  useDevRideSim(MAP_SIM_ENABLED);

  useEffect(() => {
    // Guard: do not start tracking without a valid identity.
    if (!userId || !groupId) {
      return;
    }

    // The RIDE owns the tracking: it keeps running when the rider leaves the map
    // (the crew must still see them), and it stops when the ride ends. The map
    // starts it too, so the crew's positions arrive right away.
    void startRideTracking({
      groupId,
      uid: userId,
      onBackgroundUnavailable: () => setPermsOpen(true),
    });

    // Load the ride plan saved at group creation (Create Ride modal).
    const groupService = new GroupService();
    groupService
      .getGroup(groupId)
      .then((group) => {
        if (group?.name) {
          setRideName(group.name);
          useAppStore.getState().setGroupName?.(group.name);
        }
      })
      .catch((e: unknown) => {
        warn('[MapScreen] Group name load failed:', e);
      });
    groupService
      .getRidePlan(groupId)
      .then((plan) => {
        if (!plan) return;
        const planStore = useRidePlanStore.getState();
        planStore.clearPlan();
        planStore.setStart(plan.start ?? null);
        planStore.setDestination(plan.destination ?? null);
        plan.stops.forEach((s) =>
          planStore.addStop({ id: s.id, label: s.label, lat: s.lat, lng: s.lng, icon: s.icon })
        );
        useStopsStore.getState().syncFromPlan();
      })
      .catch((e: unknown) => {
        warn('[MapScreen] Ride plan load failed:', e);
      });

    // No cleanup here: the tracking belongs to the ride (RideLifecycleBridge
    // stops it when the ride ends or the rider leaves it).
    return undefined;
  }, [userId, groupId]);

  // Opened for a ride other than the one the app remembers (e.g. rolled out from the roll call): switch the session to it.
  useEffect(() => {
    const id = navRoute?.params?.groupId;
    if (!id || id === storeGroupId) return;
    resetRideSession();
    useAppStore.getState().setGroupId(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only the route param decides
  }, [navRoute?.params?.groupId]);

  // Names and avatars for everyone in the ride.
  useEffect(() => {
    if (ride?.member_ids?.length) useProfileStore.getState().ensure(ride.member_ids);
  }, [ride?.member_ids]);

  // Recording: start (once) if the roll-out overlay did not already, and feed the recorder the other riders every second.
  useEffect(() => {
    if (ride && ride.status === 'live') startRecorderOnce(ride);
  }, [ride]);
  useEffect(() => {
    const id = setInterval(() => {
      const list = freshRiders(useRidersStore.getState().riders, userId).map((r) => r.location);
      rideRecorder.onRiders(list);
    }, 1000);
    return () => clearInterval(id);
  }, [userId]);

  // Presence: "riding" while this screen is the one in front (Stop / Arrive write their own).
  useEffect(() => {
    if (!groupId || !userId) return;
    const write = () => {
      if (navigation?.isFocused && !navigation.isFocused()) return;
      setPresence(groupId, userId, 'riding').catch(() => undefined);
    };
    write();
    const id = setInterval(write, PRESENCE_MS);
    return () => clearInterval(id);
  }, [groupId, userId, navigation]);

  // Crew voice channel (open mic from join; speaking detected from the track's audio level).
  const voice = useVoiceChannel(groupId, userId);
  const onTalkTap = useCallback(() => {
    if (!groupId || !userId) return;
    if (voice.status !== 'live') {
      push("Voice channel isn't live yet", 'warn');
      // the first tap asks for the microphone / connects, so the next tap can work
      startVoice(groupId, userId, { prompt: true }).catch(() => undefined);
      return;
    }
    toggleMuted();
  }, [groupId, userId, voice.status, push]);
  // The crew voice belongs to the RIDE (RideLifecycleBridge), not to this
  // screen: leaving the map must NOT cut the microphone or the speaker. It
  // stops when the rider leaves the ride or the ride ends.

  // Network banner: only after the socket was actually up and then dropped
  // (the first connect after mount is not a recovery) AND the rider's own
  // position has stopped as well — a dropped socket with the position still
  // flowing is a handover, not an outage.
  useEffect(() => {
    const fixAt = lastValidLocation ? extractHlcPhysical(lastValidLocation.timestamp_hlc) : null;
    const positionFresh = fixAt != null && Date.now() - fixAt < LOCATION_STALE_MS;
    const { tracker, banner } = nextNetworkBanner(networkRef.current, connected, positionFresh);
    networkRef.current = tracker;
    if (banner) setNetworkBanner(banner);
  }, [connected, lastValidLocation]);

  // The ride's SAVED plan wins over the local draft: frames/route pins must show the
  // journey this ride is actually making (start → destination), not an empty draft.
  const plan = useMemo(
    () =>
      ride?.ride_plan ?? { start: planStart, stops: planStops, destination: planDestination },
    [ride?.ride_plan, planStart, planStops, planDestination],
  );
  const fitPoints = useMemo(() => fitPointsFor(route, plan), [route, plan]);
  const signature = useMemo(() => fitSignature(plan, route != null), [plan, route]);
  // Follow the rider by default (the immersive on-route view: close zoom, tilted,
  // heading-aligned). The FIT button frames the whole route on demand. FIT used to be
  // the default whenever a route existed, which put the camera at zoom ~10 on a 30 km
  // route — the rider was a 3-pixel arrow and panning/zooming looked like the rider
  // was moving around.
  const following = followPref ?? true;
  // Read by callbacks that must see the CURRENT follow mode (the 7 s GROUP timer
  // would otherwise act on whatever it was when GROUP was pressed).
  const followingRef = useRef(following);
  followingRef.current = following;
  const padding = useMemo(
    () =>
      fitPadding({
        headerHeight: insets.top + layout.topChromeH,
        fabColumnWidth: layout.sideColumnW + layout.sideMargin,
        sheetHeight: layout.controlsBottom + layout.controlH + layout.clusterH + 8,
      }),
    [insets.top, layout],
  );
  const { fit, markFitted } = useRouteFit({
    cameraRef,
    mapReady,
    following,
    points: fitPoints,
    signature,
    padding,
    // Non-follow write: clears the follow dead-band and is logged as 'fit'. Skipped
    // while the intro owns the camera — the intro already frames the route, and a
    // second animated write here would re-stop its animation (0814b8b crash).
    writeCamera: (stop) => {
      if (introActive.current) return;
      moveCamera(stop, 'fit', 'OVERVIEW');
    },
  });

  // No route to frame (yet): put the camera on the rider instead of leaving it at
  // MapLibre's default world view.
  useEffect(() => {
    if (!mapReady || following) return;
    if (fitPoints.length > 0) return; // useRouteFit frames the route
    if (!lastValidLocation) return;
    moveCamera({
      centerCoordinate: [lastValidLocation.lng, lastValidLocation.lat],
      zoomLevel: FOLLOW_ZOOM,
      animationDuration: 600,
    }, 'no-route', 'FOLLOW');
  }, [mapReady, following, fitPoints.length, lastValidLocation, moveCamera]);


  // (fly-over temporarily disabled — bisect F)

  // Start of the ride: one glide out to the route overview, then the native follow
  // camera flies back in and tracks the rider. One imperative camera call, then the
  // platform takes over — repeated animated setCamera calls re-stop the native camera
  // mid-animation and MapLibre RN dies with "Text strings must be rendered within a
  // <Text> component" (crash on ride-screen open).

  // C3/C4: the shared navigation state. Inert unless nav.pipeline is enabled
  // (Safe Mode forces that off), in which case camera AND marker read the same
  // object — one predictor, one clock.
  const navState = useNavState(
    lastValidLocation,
    (route?.path_points as unknown as Array<[number, number]>) ?? null,
    flag('nav.pipeline'),
  );
  // C3/C4: the ONE position the camera and the own marker use. With the pipeline
  // off this is the raw fix (M1 behaviour); on, it is the shared NavState.
  const ownTarget = (() => {
    const base = followTarget(navState, lastValidLocation);
    if (!base || !flag('nav.freeSnap')) return base;
    const off = snapOffsetAt(Date.now());
    if (off.dLatDeg === 0 && off.dLngDeg === 0) return base;
    return { ...base, lat: base.lat + off.dLatDeg, lng: base.lng + off.dLngDeg };
  })();

  // A3: the own marker uses the SAME look table as the crew (one avatar language).
  const ownLook = riderMarkerLook(
    { state: 'GREEN', avatar: road.pri },
    { bg: road.bg, pri: road.pri, ink3: road.ink3, bad: road.bad, ok: road.ok },
  );
  const ownHaloRadius = (accuracyM: number) => {
    const lat = ownTarget?.lat ?? 18.52;
    const pxPerM = (zoom: number) => 1 / ((156543.03392 * Math.cos((lat * Math.PI) / 180)) / 2 ** zoom);
    // Accuracy halo in metres, converted to pixels at each zoom stop.
    return ['interpolate', ['exponential', 2], ['zoom'], 12, accuracyM * pxPerM(12), 16, accuracyM * pxPerM(16), 18, accuracyM * pxPerM(18), 20, accuracyM * pxPerM(20)];
  };
  const ownAccuracyM = Math.max(0, lastValidLocation?.accuracy_m ?? 0);
  const ownAvatarPoint = useMemo(() => {
    // C4/A3: same NavState as the camera — never an independent smoothing clock.
    if (!ownTarget) return null;
    return {
      type: 'FeatureCollection',
      features: [{
        type: 'Feature',
        id: 'me',
        properties: { heading: ownTarget.heading, fill: ownLook.fill, ring: ownLook.ring, ink: ownLook.text },
        geometry: { type: 'Point', coordinates: [ownTarget.lng, ownTarget.lat] },
      }],
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- narrow deps: re-parsing the GL source every fix is the bug this avoids
  }, [ownTarget?.lat, ownTarget?.lng, ownTarget?.heading, ownLook.fill, ownLook.ring, ownLook.text]);

  // Follow the rider with OUR filtered fix, and only when something actually changed:
  // a parked bike must not nudge the camera (raw GPS jitters ~3 m/s at rest, which at
  // zoom 17 looks exactly like the navigator swimming). One setCamera per real move.
  const locRef = useRef(lastValidLocation);
  locRef.current = lastValidLocation;
  const introPoints = useRef(fitPoints);
  introPoints.current = fitPoints;
  const introDone = useRef(false);
  const introAlive = useRef(true);

  // The intro owns the camera from the first commit it can run in. This is decided in
  // RENDER, not in an effect: effects run in declaration order and the intro effect is
  // declared after this one, so an effect-set flag would let this writer fire in the
  // same millisecond as intro-hold (the prevInFlight=1 row camera.csv caught).
  const introWillRun = mapReady && !introDone.current && introPoints.current.length > 0;
  if (introWillRun) introActive.current = true;

  useEffect(() => {
    if (!mapReady || !following || groupView || introActive.current) return;
    const loc = lastValidLocation;
    if (!loc) return;
    // C3: the target comes from the shared NavState when the pipeline is on; with
    // it off followTarget returns the raw fix, i.e. the M1 behaviour.
    if (!ownTarget) return;
    // A7: speed-adaptive zoom from ZOOM_TABLE, slew-limited, with the maneuver
    // boost when a planned stop is close. The controller stays the only writer —
    // it reads followZoom at write time.
    if (flag('nav.zoom')) {
      const nowMs = Date.now();
      zoomRef.current = {
        z: speedZoom(navState?.speed ?? loc.speed_mps ?? 0, flow.stop?.distanceM ?? null, zoomRef.current.z, (nowMs - zoomRef.current.at) / 1000),
        at: nowMs,
      };
    }
    // The controller decides: single-flight, dead-band, re-entry vs steady.
    controllerRef.current?.follow(ownTarget);
  }, [mapReady, following, groupView, lastValidLocation, ownTarget?.lat, ownTarget?.lng, ownTarget?.heading]);

  // Any transition back to follow forces one write on the next fix, even if the
  // rider has not moved (the dead-band reference is stale after a gesture).
  useEffect(() => {
    if (following) {
      controllerRef.current?.reset();
      if (autoReturnTimer.current) {
        clearTimeout(autoReturnTimer.current);
        autoReturnTimer.current = null;
      }
    }
  }, [following]);

  useEffect(() => () => {
    controllerRef.current?.dispose();
    if (autoReturnTimer.current) clearTimeout(autoReturnTimer.current);
  }, []);

  useEffect(() => () => { introAlive.current = false; introActive.current = false; }, []);
  useEffect(() => {
    // Once per ride-screen open. The route is read from a ref so a mid-flight
    // recalculation cannot cancel the intro and strand the camera in manual mode.
    if (!mapReady || introDone.current || introPoints.current.length === 0) return;
    const pts = introPoints.current;
    if (pts.length === 0) return;
    const plan = planFitCenter(pts);
    if (!plan) { introActive.current = false; return; }
    introDone.current = true;
    introSkip.current = false;
    setIntroRunning(true);
    setFollowPref(false); // the cinematic intro owns the camera
    (async () => {
      try {
        const cam = cameraRef.current;
        if (!cam) { setFollowPref(true); return; }
        // 1 · hold behind your arrow
        const start = locRef.current;
        if (start) {
          moveCamera({
            centerCoordinate: [start.lng, start.lat],
            zoomLevel: 17, pitch: FOLLOW_PITCH,
            animationDuration: 900, animationMode: 'easeTo',
          }, 'intro-hold', 'INTRO');
        }
        await intro_wait(1300);
        if (!introAlive.current || introSkip.current) return;
        // 2 · takeoff: lift to the whole route
        moveCamera({
          centerCoordinate: plan.center, zoomLevel: plan.zoom,
          pitch: 0, heading: 0, // lift off to a flat overview, like Google
          animationDuration: 1900, animationMode: 'flyTo',
        }, 'intro-overview', 'INTRO');
        await intro_wait(2500);
        if (!introAlive.current || introSkip.current) return;
        // 3 · swoop back behind your arrow
        const loc = locRef.current;
        if (loc) {
          moveCamera({
            centerCoordinate: [loc.lng, loc.lat], zoomLevel: FOLLOW_ZOOM,
            pitch: FOLLOW_PITCH, heading: loc.heading_deg ?? 0,
            animationDuration: 1900, animationMode: 'flyTo',
          }, 'intro-swoop', 'INTRO');
        }
        await intro_wait(2500);
        if (!introAlive.current || introSkip.current) return;
      } finally {
        // Every exit path releases the camera: completion, an early return, a throw.
        introActive.current = false;
        setIntroRunning(false);
        controllerRef.current?.setMode('FOLLOW');
        if (introAlive.current) setFollowPref(true); // native follow takes over
      }
    })();
  }, [mapReady, introPoints.current.length, moveCamera]);

  // Recenter control: toggles between "frame the route" and "follow me".
  const toggleFollow = useCallback(() => {
    clearAutoReturn();
    setFocusedRiderId(null);
    if (fitPoints.length === 0) {
      push('Nothing to frame yet — follow mode is on', 'warn');
      return;
    }
    setFollowPref(!following);
  }, [following, fitPoints.length, push, clearAutoReturn]);

  // FAB: open Google Maps deep link (Person C's deepLink util). Origin = where
  // the rider is right now (falling back to the planned meeting point), and the
  // destination = the ride's destination as set in the app (else the route end).
  const openGoogleMaps = useCallback(() => {
    const origin = lastValidLocation
      ? { lat: lastValidLocation.lat, lng: lastValidLocation.lng }
      : planStart
        ? { lat: planStart.lat, lng: planStart.lng }
        : null;
    const dest = planDestination
      ? { lat: planDestination.lat, lng: planDestination.lng }
      : route?.path_points?.length
        ? { lat: route.path_points[route.path_points.length - 1][0], lng: route.path_points[route.path_points.length - 1][1] }
        : null;
    if (!dest) {
      push('No route destination yet', 'warn');
      return;
    }
    const url = origin
      ? googleMapsDeepLink(origin, dest)
      : `https://www.google.com/maps/dir/?api=1&destination=${dest.lat},${dest.lng}`;
    Linking.openURL(url).catch(() => push('Could not open Google Maps', 'warn'));
  }, [lastValidLocation, planStart, planDestination, route, push]);

  const handleResolveSos = useCallback(async (sosId: string) => {
    if (!groupId) return;
    try {
      await resolveSos(sosId, groupId);
      push('SOS cancelled');
    } catch (e) {
      logError('[MapScreen] resolveSos failed:', e);
      push('Failed to cancel SOS', 'error');
    }
  }, [groupId, push]);

  const onSosEventsChange = useCallback((events: ActiveSos[]) => {
    setSosEvents(events);
  }, []);

  // "‹ Rides": return to the Groups list (the tab navigator's parent stack).
  const goToRides = useCallback(() => {
    const parent = navigation?.getParent?.();
    if (parent) {
      parent.goBack();
    } else if (navigation?.canGoBack && !navigation.canGoBack() && navigation.reset) {
      // Live is usually the only screen in the stack (reset to by the roll-out): go home instead of nowhere.
      navigation.reset({ index: 0, routes: [{ name: 'GarageTabs' }] });
    } else {
      navigation?.goBack();
    }
  }, [navigation]);

  // GROUP: fit every rider for 7 s, then the camera goes back to following / framing the route.
  const showGroup = useCallback(() => {
    mark('group-press');
    setFocusedRiderId(null); // GROUP takes the camera; focus does not survive it
    // A pending auto-return must not fire inside the group view: that "switched the
    // camera angle and dropped GROUP" 1 s after the overview ended.
    clearAutoReturn();
    const pts: { lat: number; lng: number }[] = [];
    if (lastValidLocation) pts.push({ lat: lastValidLocation.lat, lng: lastValidLocation.lng });
    useRidersStore.getState().riders.forEach((r) => pts.push({ lat: r.location.lat, lng: r.location.lng }));
    const fitPlan = planFitCenter(pts);
    if (!fitPlan) {
      push('No riders to show yet', 'warn');
      return;
    }
    setGroupView(true);
    moveCamera({
      centerCoordinate: fitPlan.center,
      zoomLevel: fitPlan.zoom,
      pitch: 0,
      heading: 0, // flat, north-up overview
      animationDuration: 600,
    }, 'group', 'GROUP_FIT');
    if (groupTimer.current) clearTimeout(groupTimer.current);
    groupTimer.current = setTimeout(() => {
      groupTimer.current = null;
      // The overview owned the camera: flipping groupView re-runs the follow
      // effect, and the controller clears its dead-band on the mode change, so
      // the next tick always writes.
      setGroupView(false);
      // Read the ref: a gesture-off or FOLLOW toggle during the 7 s must win over
      // whatever `following` was when GROUP was pressed.
      if (!followingRef.current) fit(true);
      else logCameraEvent('group-end');
    }, GROUP_VIEW_MS);
  }, [lastValidLocation, padding, fit, push, moveCamera, clearAutoReturn]);
  useEffect(() => () => {
    if (groupTimer.current) clearTimeout(groupTimer.current);
  }, []);

  // ---- End ride: the lead closes it for the crew, a rider leaves for themselves ----
  const [endRideOpen, setEndRideOpen] = useState(false);
  const [endingRide, setEndingRide] = useState(false);
  const crews = useCrewsStore((s) => s.crews);
  const crew = useMemo(() => crews.find((c) => c.id === ride?.crew_id) ?? null, [crews, ride?.crew_id]);
  const isRideLead = userId != null && ride != null && leadUid(ride, crew) === userId;

  const endRide = useCallback(async () => {
    if (endingRide || !userId || !groupId) return;
    setEndingRide(true);
    setEndRideOpen(false);
    try {
      const riders = ride?.member_ids.length ?? 1;
      if (isRideLead) {
        await endRideForEveryone(userId, groupId, riders);
        push('Ride ended — your log is saved', 'info');
      } else {
        await endRideForSelf(userId, groupId, riders);
        push('You left the ride — the crew keeps riding', 'info');
      }
      leaveRoadToRecap(groupId);
    } catch (e) {
      warn('[MapScreen] end ride failed:', e);
      push('Could not end the ride. Try again', 'error');
      setEndingRide(false);
    }
  }, [endingRide, userId, groupId, ride?.member_ids.length, isRideLead, push]);

  // ---- live values: all from real data; null/empty when there is nothing to show ----
  const others = useMemo(() => freshRiders(riders, userId), [riders, userId]);
  const own = lastValidLocation ? { lat: lastValidLocation.lat, lng: lastValidLocation.lng } : null;
  const nearest = nearestRider(own, others);
  const sosFrom = sosEvents.find((e) => !e.resolved && !e.isSender)?.rider_id ?? null;
  const nameOf = useCallback((id: string) => riderName(profiles, id, userId), [profiles, userId]);
  const flowStops = useMemo<FlowStop[]>(
    () => planStops.map((st) => ({ id: st.id, label: st.label, lat: st.lat, lng: st.lng, name: st.label.split(',')[0] })),
    [planStops],
  );
  const flow = useLiveFlow({
    groupId,
    userId,
    fix: lastValidLocation,
    routePath: route?.path_points ?? null,
    clusters: activeClusters,
    stops: flowStops,
    destination: planDestination ? { lat: planDestination.lat, lng: planDestination.lng } : null,
    nameOf,
    push,
    onOpenStop: (stopId) => {
      if (groupId) navigation?.navigate?.('Stop', { groupId, stopId });
    },
    onArrive: () => {
      if (groupId) navigation?.navigate?.('Arrive', { groupId });
    },
    units,
  });
  const stale = staleRider(riders, userId);
  // Left-to-ride from the live position along the actual path — never the
  // planned totals (those do not shrink and belong to a possibly stale route).
  const progress = useMemo(
    () =>
      route && lastValidLocation
        ? routeProgress(
            route.path_points,
            { lat: lastValidLocation.lat, lng: lastValidLocation.lng },
            route.eta_minutes,
            route.turn_steps,
          )
        : null,
    [route, lastValidLocation],
  );

  // B5: spoken turn guidance. The flag stays OFF until the audible device check;
  // the scheduler below is the whole implementation, so flipping the flag is the
  // only thing left. PTT wins: an instruction that arrives while the crew channel
  // is active is held (one, not a queue) and spoken when it ends if still fresh.
  const voiceAnnounced = useRef<AnnounceState | null>(null);
  const voiceDeferred = useRef<{ text: string; stepKey: string; atMs: number } | null>(null);
  // B2: free-snap. Only while the pipeline says we are OFF the route, at most one
  // request per 10 s and 300 per ride; the correction is held flat and dropped
  // when no fresh answer arrived. The server enforces its own per-user quota.
  const snapBatch = useRef<Array<{ lat: number; lng: number }>>([]);
  const [, bumpSnap] = useState(0);
  useEffect(() => {
    resetSnapSession();
    snapBatch.current = [];
  }, [groupId]);
  useEffect(() => {
    if (!flag('nav.freeSnap') || !lastValidLocation || !navState) return;
    if (navState.onRoute) return; // the route snap already owns the position
    snapBatch.current = pushBatch(snapBatch.current, { lat: lastValidLocation.lat, lng: lastValidLocation.lng });
    const now = Date.now();
    if (!snapDue(now)) return;
    const batch = snapBatch.current.slice(-100);
    void requestSnap(batch, { baseUrl: ROUTING_BASE_URL }).then((snapped) => {
      if (!snapped || snapped.length === 0) {
        recordSnapFailure(Date.now()); // back off 30 s, then retry
        return;
      }
      const last = snapped[snapped.length - 1];
      recordSnap(snapOffset({ lat: lastValidLocation.lat, lng: lastValidLocation.lng }, last), Date.now());
      bumpSnap((n) => n + 1);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one request per fix, gated by snapDue
  }, [lastValidLocation, navState?.onRoute]);

  const nextManeuver = useMemo(() => {
    if (!route || !lastValidLocation) return null;
    return nextTurn(
      route.path_points,
      { lat: lastValidLocation.lat, lng: lastValidLocation.lng, heading_deg: lastValidLocation.heading_deg } as never,
      route.turn_steps,
      lastValidLocation.heading_deg,
    );
  }, [route, lastValidLocation]);
  useEffect(() => {
    if (!flag('nav.voice') || !nextManeuver) return;
    const stepKey = `${nextManeuver.step.lat},${nextManeuver.step.lng}`;
    const decision = announcementFor({
      stepKey,
      distanceM: nextManeuver.distanceM,
      speedMps: lastValidLocation?.speed_mps ?? 0,
      last: voiceAnnounced.current,
    });
    if (!decision) return;
    voiceAnnounced.current = decision;
    const text = instructionText(nextManeuver.distanceM, nextManeuver.step.instruction ?? 'turn ahead');
    if (voice.talking) {
      voiceDeferred.current = { text, stepKey, atMs: Date.now() };
      return;
    }
    void speakInstruction(text, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- nextManeuver is derived from these
  }, [route, lastValidLocation, voice.talking, nextManeuver]);
  useEffect(() => {
    if (voice.talking || !voiceDeferred.current) return;
    const d = voiceDeferred.current;
    voiceDeferred.current = null;
    if (isDeferredStale(d, d.stepKey, Date.now())) return;
    void speakInstruction(d.text, flag('nav.voice'));
  }, [voice.talking]);

  // B3: viewport bounds for the off-screen chips, polled at 2 Hz — never per frame.
  useEffect(() => {
    if (!mapReady || groupView === undefined) return undefined;
    let alive = true;
    const poll = async () => {
      try {
        const b = await mapViewRef.current?.getVisibleBounds?.();
        if (alive && b) setChipBounds({ west: b.west, south: b.south, east: b.east, north: b.north });
      } catch {
        // bounds are best-effort; chips simply do not render
      }
    };
    void poll();
    const id = setInterval(() => void poll(), 500);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [mapReady, groupView]);
  const chips = useMemo(() => {
    if (!chipBounds || !lastValidLocation) return [];
    const others = Array.from(riders.entries())
      .filter(([id]) => id !== userId)
      .map(([riderId, entry]) => ({ riderId, location: entry.location }))
      .filter((r) => r.location && Number.isFinite(r.location.lat) && Number.isFinite(r.location.lng));
    const { width, height } = Dimensions.get('window');
    return offScreenChips(lastValidLocation, others, { ...chipBounds, width, height });
  }, [chipBounds, lastValidLocation, riders, userId]);

  const sosRiderIds = useMemo(() => sosEvents.filter((e) => !e.resolved).map((e) => e.rider_id), [sosEvents]);

  // B3.3: one focus path for chips, strip and avatars. The controller owns the
  // write; the 8 s auto-return and any gesture/FOLLOW bring the camera home.
  const focusRider = useCallback(
    (riderId: string) => {
      const entry = riders.get(riderId);
      if (!entry) return;
      controllerRef.current?.move(
        {
          centerCoordinate: [entry.location.lng, entry.location.lat],
          zoomLevel: FOLLOW_ZOOM,
          pitch: FOLLOW_PITCH,
          heading: entry.location.heading_deg ?? 0,
          animationDuration: T.REENTRY_MS,
          animationMode: 'easeTo',
        },
        { mode: `RIDER_FOCUS:${riderId}`, trigger: 'rider-chip' },
      );
      setFocusedRiderId(riderId);
      armAutoReturn();
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- armAutoReturn is stable for a ride
    [riders],
  );
  // B3.3: after the easeTo, track that rider through the same controller. Any
  // gesture (following=false), GROUP, SOS, the FOLLOW button or the 8 s
  // auto-return clears the focus and own follow resumes.
  useEffect(() => {
    if (!focusedRiderId) return;
    if (!following || groupView) {
      setFocusedRiderId(null);
      return;
    }
    const entry = riders.get(focusedRiderId);
    if (!entry) {
      setFocusedRiderId(null);
      return;
    }
    controllerRef.current?.follow({
      lat: entry.location.lat,
      lng: entry.location.lng,
      heading: entry.location.heading_deg ?? 0,
    });
  }, [focusedRiderId, riders, following, groupView]);

  const strip = useMemo(() => {
    if (!flag('crew.strip') || !lastValidLocation) return { entries: [], overflow: 0 };
    // The strip lists the same fresh crew the map paints: stale (GREY) and
    // spoofed riders are not candidates for "who is ahead of me".
    const others = freshRiders(riders, userId).map((entry) => ({
      riderId: entry.location.rider_id,
      location: entry.location,
    }));
    return riderStrip(
      lastValidLocation,
      others,
      route?.path_points as unknown as Array<[number, number]> | undefined,
      sosRiderIds,
    );
  }, [riders, userId, lastValidLocation, route?.path_points, sosRiderIds]);

  const status = liveStatus({
    own,
    others,
    gpsWeak: flag('nav.gpsWeak') && !!navState?.gpsWeak,
    // B1: the arrival HUD appears within 200 m; the Arrive screen still owns arrival.
    arrivingM: progress && progress.remainingKm != null ? progress.remainingKm * 1000 : null,
    signalLost: networkBanner === 'lost',
    sosFrom,
    hazard: flow.hazard,
    signal: flow.signal,
    event: crewNotice ? { name: crewNotice.name, label: crewNotice.label } : null,
    stop: flow.stop,
    staleRider: stale ? { name: nameOf(stale.riderId), ageS: stale.ageS } : null,
    nameOf,
    units,
  });
  // Looking at an SOS: fit rider → SOS once, per SOS id (the rider glances then keeps riding).
  const lastFitSos = useRef<string | null>(null);
  useEffect(() => {
    const sos = sosEvents.find((e) => !e.resolved && !e.isSender);
    if (!sos || lastFitSos.current === sos.sos_id || !lastValidLocation) return;
    lastFitSos.current = sos.sos_id;
    setFocusedRiderId(null); // SOS owns the camera; a rider focus must not fight it
    const fitPlan = planFitCenter([
      { lat: lastValidLocation.lat, lng: lastValidLocation.lng },
      { lat: sos.lat, lng: sos.lng },
    ]);
    if (!fitPlan) return;
    moveCamera({
      centerCoordinate: fitPlan.center,
      zoomLevel: fitPlan.zoom,
      pitch: 0,
      heading: 0,
      animationDuration: 600,
    }, 'sos', 'SOS_FOCUS');
  }, [sosEvents, lastValidLocation, padding, moveCamera]);
  const sosActive = sosEvents.some((e) => e.isSender && !e.resolved);
  const speedKmh = lastValidLocation && Number.isFinite(lastValidLocation.speed_mps) ? Math.max(0, lastValidLocation.speed_mps * 3.6) : null;
  const etaClock = progress?.remainingMin != null ? clockAfter(progress.remainingMin) : null;
  const remainingKm = progress?.remainingKm ?? null;
  // Degraded straight-line fallback (exactly [origin, destination]): the HUD
  // marks the number as an estimate instead of presenting road kilometres.
  const routeEstimated = isStraightLineEstimate(route?.path_points);
  const toLabel = (ride?.ride_plan?.destination ?? planDestination)?.label?.split(',')[0] ?? null;
  const ctlH = layout.controlH;
  const controlsBottom = layout.controlsBottom;

  // Recorder events that start on a transition: a gap opening (> 500 m spread) — once per gap.
  const gapOpen = own != null && others.length > 0 && groupSpreadM([own, ...others.map((r) => r.location)]) > GAP_EVENT_M;
  const gapWas = useRef(false);
  useEffect(() => {
    if (gapOpen && !gapWas.current) rideRecorder.addEvent('gap', status.key === 'gap' ? (status.subtitle ?? 'Gap opened') : 'Gap opened');
    gapWas.current = gapOpen;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the edge is what matters
  }, [gapOpen]);

  // The status plate is a heads-up. Event / warning banners (SOS, hazard, signal,
  // stop ahead, gap…) stay until they expire on their own; the quiet resting
  // banner (RIDING SOLO / FINDING YOU) shows for ~2.5 s, then fades and frees
  // the space so the turn guide moves up into it.
  const plateShown = !voice.talking && !flow.confirm;
  const [plateHidden, setPlateHidden] = useState(false);
  const plateOpacity = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    setPlateHidden(false);
    plateOpacity.setValue(1);
    if (!plateShown || EVENT_STATUS_KEYS.has(status.key)) return undefined;
    const timer = setTimeout(() => {
      Animated.timing(plateOpacity, { toValue: 0, duration: 350, useNativeDriver: true }).start(({ finished }) => {
        if (finished) setPlateHidden(true);
      });
    }, 2500);
    return () => clearTimeout(timer);
  }, [plateShown, status.key, plateOpacity]);

  // Tapping the plate: the useful next step for what it says.
  const onPlateTap = useCallback(() => {
    switch (status.key) {
      case 'gap':
        setSignalOpen(true);
        break;
      case 'stop-ahead':
        if (groupId && flow.stop) {
          markStopVisited(groupId, flow.stop.id);
          navigation?.navigate?.('Stop', { groupId, stopId: flow.stop.id });
        }
        break;
      case 'together':
        push('Everyone is within 600 m. We alert you past that', 'info');
        break;
      case 'sos':
        break;
      default:
        showGroup();
    }
  }, [status.key, groupId, flow.stop, navigation, push, showGroup]);

  // Explicit empty state: no demo-group fallback. All hooks above run
  // unconditionally, so this early return is hook-safe.
  if (!groupId) {
    return (
      <View style={styles.noGroup}>
        <Text style={styles.noGroupTitle}>No ride selected</Text>
        <Text style={styles.noGroupSub}>
          Join or create a group ride to see the live map.
        </Text>
      </View>
    );
  }

  const topInset = Math.max(topH, insets.top + layout.topChromeH - HEADER_PAD) + HEADER_PAD;

  return (
    <View style={styles.container}>
      {/* A failed Ola style must not look like a working map: say so. */}
      {olaStyleError ? (
        <View style={styles.mapError} pointerEvents="none">
          <Text style={styles.mapErrorText}>{`Map tiles unavailable: ${olaStyleError}`}</Text>
        </View>
      ) : null}
      {/* Layer 0 — Map */}
      {!mapReady ? (
        <View style={[styles.map, { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 5 }]} pointerEvents="none">
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={styles.mapErrorText as any}>Loading map…</Text>
          </View>
        </View>
      ) : null}
      <MapLibreGL.MapView
        ref={mapViewRef as never}
        style={styles.map}
        onLongPress={(e) => {
          // Long-press drops a pin and plans a route to it. Local draft only: the
          // group route is unchanged until the rider confirms on the Route step.
          const ev = e as unknown as {
            geometry?: { coordinates?: number[] };
            nativeEvent?: { coordinates?: number[] };
          };
          const c = ev?.geometry?.coordinates ?? ev?.nativeEvent?.coordinates;
          if (!Array.isArray(c) || c.length < 2) return;
          const lat = Number(c[1]);
          const lng = Number(c[0]);
          if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
          setDroppedPin({ lat, lng });
          usePlanDraftStore.getState().setDestination({ label: 'Dropped pin', lat, lng });
          navigation?.navigate?.('PlanRoute');
        }}
        mapStyle={olaStyle ?? undefined}
        zoomEnabled
        scrollEnabled
        rotateEnabled
        pitchEnabled
        compassEnabled={false}
        onDidFinishLoadingMap={() => {
          setMapReady(true);
        }}
        onRegionDidChange={(e) => {
          // A gesture by the rider takes the camera off follow: keep the view they chose.
          const p = e?.properties as unknown as
            | { isUserInteraction?: boolean; animated?: boolean; heading?: number }
            | undefined;
          if (typeof p?.heading === 'number') setMapHeading(p.heading);
          if (p?.isUserInteraction && !p?.animated) {
            const wasFollowing = followingRef.current;
            markFitted();
            setFollowPref(false);
            controllerRef.current?.setMode('FREE');
            logCameraEvent('gesture-off');
            // A gesture takes the camera off follow and it STAYS off: the rider set
            // this view with their fingers, so only the FOLLOW button brings the
            // camera back. (A timer used to re-follow after 8 s, which yanked the
            // view away mid-pan — reported from the field.) `wasFollowing` is kept
            // for the log below and for callers that need the previous state.
            void wasFollowing;
          }
        }}
      >
        {/* The camera is driven by our EKF fix (the dead-banded effect above) — native
            follow is OFF, otherwise two drivers fight and the puck swims. */}
        <MapLibreGL.Camera
          ref={cameraRef}
          // Start at the rider (when known) at the nav zoom: without this the first
          // frames show MapLibre's default world view until the intro moves it.
          defaultSettings={lastValidLocation ? {
            centerCoordinate: [lastValidLocation.lng, lastValidLocation.lat],
            zoomLevel: FOLLOW_ZOOM,
            pitch: FOLLOW_PITCH,
          } : undefined}
        />
        {/* Layer 1 — map overlays. A4 z-order (GL): crew < own; speaking > others
            is handled inside the crew layer. SOS markers are native MarkerViews. */}
        <MapErrorBoundary>
          <RiderMarkerOverlay groupId={groupId} sosRiderIds={sosRiderIds} />
          {droppedPin ? (
            <MapLibreGL.ShapeSource
              id="dropped-pin-source"
              shape={{
                type: 'Feature',
                properties: {},
                geometry: { type: 'Point', coordinates: [droppedPin.lng, droppedPin.lat] },
              } as never}
            >
              <MapLibreGL.CircleLayer
                id="dropped-pin-ring"
                style={{ circleRadius: 9, circleColor: '#FFFFFF', circleStrokeWidth: 3, circleStrokeColor: '#D7263D', circlePitchAlignment: 'map' }}
              />
              <MapLibreGL.SymbolLayer
                id="dropped-pin-label"
                style={{ textField: 'Dropped pin', textSize: 11, textColor: '#10110E', textHaloColor: '#FFFFFF', textHaloWidth: 2, textOffset: [0, -1.8], textAnchor: 'top' } as never}
              />
            </MapLibreGL.ShapeSource>
          ) : null}
          {lastValidLocation ? (
            <MapLibreGL.ShapeSource id="own-avatar-source" shape={ownAvatarPoint as any}>
              {/* A3: accuracy halo in real metres (refreshed per zoom, latitude-aware). */}
              {ownAccuracyM > 0 ? (
                <MapLibreGL.CircleLayer
                  id="own-accuracy-halo"
                  style={{
                    circleRadius: ownHaloRadius(ownAccuracyM) as any,
                    circleColor: ownLook.ring,
                    circleOpacity: 0.18,
                    circlePitchAlignment: 'map',
                  }}
                />
              ) : null}
              {/* "You" ring, then the avatar disc from the shared look table. */}
              <MapLibreGL.CircleLayer
                id="own-you-ring"
                style={{
                  circleRadius: 13,
                  circleColor: 'transparent',
                  circleStrokeWidth: 3,
                  circleStrokeColor: '#FFFFFF',
                  circlePitchAlignment: 'map',
                }}
              />
              <MapLibreGL.CircleLayer
                id="own-avatar-core"
                style={{
                  circleRadius: 9,
                  circleColor: ownLook.fill,
                  circleStrokeWidth: 2,
                  circleStrokeColor: ownLook.ring,
                  circlePitchAlignment: 'map',
                }}
              />
              {/* A3: heading chevron — map-relative rotation, so it points where the
                  rider is heading on screen at any camera bearing. */}
              <MapLibreGL.SymbolLayer
                id="own-heading-chevron"
                style={{
                  textField: '▲',
                  textSize: 11,
                  textColor: ownLook.text,
                  textRotate: ['get', 'heading'] as any,
                  textOffset: [0, -1.7],
                  textAnchor: 'center',
                  textAllowOverlap: true,
                  textIgnorePlacement: true,
                }}
              />
            </MapLibreGL.ShapeSource>
          ) : null}
          <HazardOverlayMapLayer groupId={groupId} onHazardPress={setSelectedHazard} />
          <SosOverlayMapLayer groupId={groupId} userId={userId ?? undefined} onSosEventsChange={onSosEventsChange} />
          <RouteOverlay groupId={groupId} />
        </MapErrorBoundary>
      </MapLibreGL.MapView>

      {/* Tap anywhere that is not a control to skip the cinematic intro. */}
      {introRunning ? (
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={() => {
            introSkip.current = true;
            introActive.current = false;
            setIntroRunning(false);
            controllerRef.current?.setMode('FOLLOW');
            setFollowPref(true);
          }}
          accessibilityLabel="Skip the intro"
          accessibilityRole="button"
          testID="intro-skip"
        />
      ) : null}

      <MapMetricsOverlay visible={MAP_SIM_ENABLED} />

      <Vignettes />

      {/* B3: off-screen crew chips. Screen-space, 2 Hz bounds poll, tap to focus. */}
      {flag('crew.chips') && !groupView
        ? chips.map((c) => {
            const entry = riders.get(c.riderId);
            if (!entry) return null;
            const { width, height } = Dimensions.get('window');
            const label = c.distanceM >= 1000 ? `${(c.distanceM / 1000).toFixed(1)} km` : `${Math.round(c.distanceM)} m`;
            return (
              <Pressable
                key={c.riderId}
                style={[styles.riderChip, { left: c.edgeX * width - 28, top: c.edgeY * height - 28 }]}
                onPress={() => focusRider(c.riderId)}
                accessibilityRole="button"
                accessibilityLabel={`Focus ${nameOf(c.riderId)}, ${label} away`}
                testID={`rider-chip-${c.riderId}`}
              >
                <Text style={[styles.riderChipArrow, { transform: [{ rotate: `${c.bearingDeg - mapHeading}deg` }] }]} maxFontSizeMultiplier={2}>
                  ▲
                </Text>
                <Text style={styles.riderChipText} maxFontSizeMultiplier={2}>{label}</Text>
              </Pressable>
            );
          })
        : null}

      {/* Layer 2 — floating UI */}

      {/* Header row + the one status plate */}
      <View
        style={[styles.top, { paddingTop: insets.top + HEADER_PAD, paddingHorizontal: hudX }]}
        pointerEvents="box-none"
        onLayout={(e) => setTopH(Math.round(e.nativeEvent.layout.height))}
      >
        <View style={styles.headerRow}>
          {navigation ? (
            <PressableScale
              style={styles.iconBtn}
              onPress={goToRides}
              haptic="tap"
              accessibilityLabel="Back to rides"
              accessibilityRole="button"
            >
              <Icon name="back" size={22} color={road.ink} />
            </PressableScale>
          ) : null}
          <View style={styles.titleBox}>
            <Text style={styles.title} numberOfLines={1}>
              {ride?.name ?? rideName ?? groupId.slice(0, 8)}
            </Text>
            <FlStatusOverlay />
          </View>
          <LivePill variant={connected ? 'live' : 'grey'} />
        </View>
        <View style={{ marginTop: HEADER_PAD }}>
          {voice.talking ? (
            <TalkPlate />
          ) : flow.confirm ? (
            <HazardConfirmButtons onAnswer={flow.answerConfirm} name={hazardName(flow.confirm.cluster.hazard_type)} />
          ) : plateHidden ? null : (
            <Animated.View style={{ opacity: plateOpacity }}>
              <Plate
                key={status.key}
                testID="status-plate"
                tone={status.tone}
                icon={status.icon}
                title={status.title}
                subtitle={status.subtitle}
                titleSize={status.title.length > 17 ? 23 : 28}
                style={{ minHeight: layout.plateH }}
                onPress={onPlateTap}
              />
            </Animated.View>
          )}
        </View>
      </View>

      {/* Network banner */}
      {networkBanner && (
        <View style={[styles.bannerWrap, { top: topInset }]}>
          <NetworkBanner
            state={networkBanner}
            onDismiss={() => setNetworkBanner(null)}
          />
        </View>
      )}

      {/* Toasts: below the plate (and below the banner when it is up) */}
      <ToastContainer top={topInset + (networkBanner ? NETWORK_BANNER_H : 0)} align="end" />

      {/* Turn-by-turn banner: below the plate, inset from the sides so it fits
          the screen with even margins (never edge-to-edge). */}
      <View
        style={[styles.turnWrap, { top: topH + 8, paddingHorizontal: hudX }]}
        pointerEvents="box-none"
      >
        <TurnGuide />
      </View>

      {/* Side buttons: group view, follow/fit. Route details + Google Maps live behind the speed / ETA cluster. */}
      <View style={[styles.sideColumn, { top: topInset + layout.sideGap, right: hudX, gap: layout.sideGap }]} pointerEvents="box-none">
        <SideButton icon="group" label="GROUP" active={groupView} onPress={showGroup} accessibilityLabel="Show the whole group" testID="side-group" />
        <SideButton
          icon={following ? 'target' : 'gps'}
          label={following ? 'FIT' : 'FOLLOW'}
          active={following}
          onPress={toggleFollow}
          accessibilityLabel={following ? 'Show the whole route' : 'Follow my location'}
          testID="side-follow"
        />
        {Math.abs(mapHeading) > 1 && following ? (
          <SideButton
            icon="nav"
            label="N"
            onPress={() => {
              controllerRef.current?.move(
                {
                  centerCoordinate: lastValidLocation ? [lastValidLocation.lng, lastValidLocation.lat] : undefined,
                  zoomLevel: FOLLOW_ZOOM,
                  pitch: FOLLOW_PITCH,
                  heading: 0,
                  animationDuration: T.REENTRY_MS,
                  animationMode: 'easeTo',
                },
                { mode: 'FOLLOW', trigger: 'compass' },
              );
              setMapHeading(0);
            }}
            onLongPress={() => navigation?.navigate?.('Diagnostics')}
            accessibilityLabel="Compass: reset the map to north"
            testID="side-compass"
          />
        ) : null}
        {/* MAP_DEBUG_LOG only: shares raw-gps / filtered / camera / perf CSVs. */}
        {MAP_DEBUG_LOG ? (
          <SideButton
            icon="log"
            label="LOG"
            onPress={() => {
              const n = exportMapDebugLogs();
              push(`${n} rows → logcat (MAPDBG)`, 'info');
            }}
            accessibilityLabel="Export map debug logs"
            testID="side-debug-log"
          />
        ) : null}
      </View>

      {/* Info cards (hazard / SOS / rider) sit above the controls */}
      <View style={[styles.bottom, { bottom: controlsBottom + ctlH + 12 }]} pointerEvents="box-none">
        <ScrollView
          style={{ maxHeight: layout.infoCardsMaxH, marginHorizontal: layout.sideMargin }}
          contentContainerStyle={{ paddingRight: layout.sideColumnW - layout.gutter }}
          pointerEvents="box-none"
        >
          {selectedHazard ? (
            <HazardOverlayInfoCard
              selectedCluster={selectedHazard}
              userId={userId ?? ''}
              onDismiss={() => setSelectedHazard(null)}
            />
          ) : null}
          <SosOverlayInfoCards
            sosEvents={sosEvents}
            userId={userId ?? ''}
            onResolve={handleResolveSos}
            onNavigate={(lat, lng) => {
              Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`).catch(
                () => push('Could not open Google Maps', 'warn'),
              );
            }}
          />
          <RiderInfoCard />
        </ScrollView>
      </View>

      {/* B3.2: rider strip — leader first, SOS pinned, hidden on a solo ride. */}
      {flag('crew.strip') && strip.entries.length > 0 ? (
        <View style={{ position: 'absolute', left: layout.sideMargin, right: layout.sideMargin, bottom: controlsBottom + ctlH + ROUTE_SHEET_HANDLE_H + 96, zIndex: 21 }} pointerEvents="box-none">
          <RiderStrip entries={strip.entries} overflow={strip.overflow} nameOf={nameOf} onFocus={focusRider} />
        </View>
      ) : null}

      {/* Speed, ETA, distance left — tap for route details (opens the bottom sheet) */}
      <View style={{ position: 'absolute', left: layout.sideMargin, right: layout.sideMargin, bottom: controlsBottom + ctlH + ROUTE_SHEET_HANDLE_H, zIndex: 20 }} pointerEvents="box-none">
        <SpeedCluster
          speedKmh={speedKmh}
          etaClock={etaClock}
          remainingKm={remainingKm}
          toLabel={toLabel}
          onPress={() => routeSheetRef.current?.expand()}
          units={units}
          glove={glove}
          estimated={routeEstimated}
        />
      </View>

      {/* Google-Maps-style draggable bottom sheet: the four control cards are its
          header; the route details fill in below them when dragged up. */}
      <RouteBottomSheet
        ref={routeSheetRef}
        testID="route-sheet"
        headerHeight={ctlH}
        bottomPad={controlsBottom}
        header={
          <View style={[styles.controlsRow, { alignItems: 'flex-end' }]}>
            <View style={{ height: ctlH, width: layout.sosKeyW, flexShrink: 0, justifyContent: 'center' }}>
              <SosFab
                width={layout.sosKeyW}
                height={ctlH}
                onHoldComplete={() => {
                  rideRecorder.addEvent('sos', 'SOS sent');
                  triggerSosFlow(groupId).catch((e: unknown) => warn('[MapScreen] triggerSosFlow failed:', e));
                }}
                disabled={sosActive}
              />
            </View>
            <ControlKey icon="signal" label="Signal" glove={glove} onPress={() => setSignalOpen(true)} accessibilityLabel="Send a quick signal" testID="key-signal" />
            <ControlKey icon="haz" label="Hazard" glove={glove} onPress={() => setHazardOpen(true)} accessibilityLabel="Report a hazard" testID="key-hazard" />
            <ControlKey
              icon="mic"
              label={voice.talking ? 'Talking' : voice.muted ? 'Muted' : 'Talk'}
              glove={glove}
              active={voice.talking}
              onPress={onTalkTap}
              accessibilityLabel="Talk to the crew"
              accessibilityHint={voice.muted ? 'Tap to unmute the crew mic' : 'Tap to mute the crew mic'}
              testID="key-talk"
            />
          </View>
        }
      >
        <RouteDetailsContent
          avoidHazards={avoidHazardTypes.length > 0}
          onToggleAvoidHazards={() => {
            const toggle = getToggleAvoidHazards();
            if (toggle) {
              toggle();
            } else {
              push('Route not ready yet', 'warn');
            }
          }}
          onOpenInGoogleMaps={openGoogleMaps}
          onEndRide={() => setEndRideOpen(true)}
        />
      </RouteBottomSheet>

      {/* Sheets */}
      <SignalSheet
        visible={signalOpen}
        groupId={groupId}
        riderId={userId ?? ''}
        onSend={() => {
          setSignalOpen(false);
          rideRecorder.countSignal();
        }}
        onClose={() => setSignalOpen(false)}
      />
      <HazardSheet
        visible={hazardOpen}
        onClose={() => setHazardOpen(false)}
        groupId={groupId}
        riderId={userId}
        location={lastValidLocation}
        onReported={(type) => {
          rideRecorder.countHazard();
          rideRecorder.addEvent('hazard', `Reported ${hazardName(type).toLowerCase()}`);
        }}
      />
      {/* End ride — the lead ends it for the crew, a rider for themselves. */}
      <PermsSheet
        visible={permsOpen}
        onClose={() => setPermsOpen(false)}
        reason="We cannot track this ride with the screen off until location is set to 'Allow all the time'. Open settings and pick Location → Allow all the time."
      />

      <Sheet visible={endRideOpen} onClose={() => setEndRideOpen(false)} testID="sheet-EndRide" accessibilityLabel="End ride">
        <Text style={roadType.h2} accessibilityRole="header">{isRideLead ? 'End the ride for everyone?' : 'Leave the ride?'}</Text>
        <Text style={[roadType.sm, { marginTop: 8 }]}>
          {isRideLead
            ? 'The whole crew is told the ride is ending and every phone saves its own log.'
            : 'Your log is saved and you leave the ride. The crew keeps riding.'}
        </Text>
        <Button
          label={isRideLead ? 'End ride for everyone' : 'Leave the ride'}
          variant="danger"
          style={{ marginTop: 16 }}
          loading={endingRide}
          onPress={() => void endRide()}
          testID="end-ride-confirm"
          accessibilityLabel={isRideLead ? 'End ride for everyone' : 'Leave the ride'}
        />
        <Button label="Keep riding" variant="soft" style={{ marginTop: 8 }} disabled={endingRide} onPress={() => setEndRideOpen(false)} testID="end-ride-cancel" />
      </Sheet>
    </View>
  );
}
