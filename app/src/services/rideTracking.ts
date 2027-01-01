/**
 * The ride's location tracking — owned by the RIDE, not by the map screen.
 *
 * A rider's position must keep flowing for the whole ride: while they are on
 * another tab, with the screen off, or talking to the crew. When the map screen
 * owned the tracker, leaving the map stopped the publishing and the crew saw
 * the rider as "no signal" — which is exactly what the ride test showed.
 *
 * So: the ride starts it and the ride ends it (RideLifecycleBridge). The map
 * may also start it — so the map works even before the bridge sees the ride —
 * but it never stops it. Starting twice for the same ride is a no-op.
 */
import { Platform } from 'react-native';
import { Ekf } from '@tracking/ekf';
import { accelUnitScale } from '@tracking/accelUnits';
import { loadEkfState } from '@tracking/ekfStore';
import { loadHlc } from '@tracking/hlcStore';
import { SensorStream } from '@tracking/sensorStream';
import { TrackingService } from '@tracking/trackingService';
import { useRouteStore } from '@routing/client/routeStore';
import { getLocationSocket } from './socketService';
import { OwnLocationPublisher, isUsableOwnFix } from './ownLocationPublisher';
import { rideRecorder } from './rideRecorder';
import { noteAnyFix } from './sosFlowService';
import { bump, noteFix, noteMockLocation, noteTick } from './mapDiagnostics';
import { requestSmsPermission } from './sosSms';
import { useRidersStore, withoutOwnRider } from '../store/ridersStore';
import { useToastStore } from '../store/toastStore';
import { hasAlwaysLocation } from './permissionsService';
import { warn } from '../utils/log';
import { flag } from '../config/mapFlags';

/** Raw GPS fixes are off: the EKF's output is what the crew sees. */
const USE_RAW_GPS = false;

interface Active {
  groupId: string;
  uid: string;
  service: TrackingService;
}

let active: Active | null = null;

/** The last fix of any quality (a rough position still beats none in an SOS). */
let lastAnyFix: { lat: number; lng: number } | null = null;

/** The last fix of any quality, for the SOS flow. */
export function getLastAnyFix(): { lat: number; lng: number } | null {
  return lastAnyFix;
}

/** True when this ride is being tracked right now. */
export function isRideTracking(groupId?: string): boolean {
  return !!active && (groupId == null || active.groupId === groupId);
}

/**
 * Start tracking for a ride (and subscribe to the crew's positions).
 *
 * `onBackgroundUnavailable` is called when background location is off — the
 * rider has to enable "Allow all the time" for the ride to survive the screen
 * locking, and the caller (the map) is the one that can show a sheet for it.
 */
export async function startRideTracking(opts: {
  groupId: string;
  uid: string;
  onBackgroundUnavailable?: () => void;
}): Promise<void> {
  const { groupId, uid } = opts;
  if (!groupId || !uid) return;
  if (active && active.groupId === groupId && active.uid === uid) return; // already tracking this ride

  // Another ride was being tracked: release it first.
  stopRideTracking();

  // The ride is starting: make sure the SOS text can actually be sent (SMS +
  // the telephony grant the platform's SMS routine needs) before an emergency,
  // so the red screen never has to open a permission dialog.
  void requestSmsPermission();

  // Resume the EKF from persisted state when it is valid and fresh; a missing,
  // corrupt, out-of-range or stale state safely cold-starts instead of
  // throwing or trusting an over-confident old covariance.
  let ekf: Ekf;
  let ekfInitialized = false;
  try {
    const restored = loadEkfState();
    if (restored) {
      ekf = Ekf.fromState(restored);
      ekfInitialized = true;
    } else {
      ekf = new Ekf({ lat: 0, lng: 0, vehicleModel: flag('tracking.vehicleModel'), spoofGate: flag('tracking.spoofGate'), headingQ4: flag('tracking.headingQ4') });
    }
  } catch {
    ekf = new Ekf({ lat: 0, lng: 0, vehicleModel: flag('tracking.vehicleModel'), spoofGate: flag('tracking.spoofGate'), headingQ4: flag('tracking.headingQ4') });
  }
  // react-native-sensors reports g on iOS and m/s² on Android (see
  // @tracking/accelUnits). Pass the platform scale so the attitude filter
  // always receives m/s².
  const sensors = new SensorStream({ accelScale: accelUnitScale(Platform.OS) });
  const socket = getLocationSocket();
  const hlc = loadHlc();

  // Own fixes never come back over the socket (server excludes the sender),
  // so the publisher feeds the route/alerts/stops stores directly.
  const publisher = new OwnLocationPublisher(
    { socket, riderId: uid, groupId },
    (fix) => {
      lastAnyFix = { lat: fix.lat, lng: fix.lng };
      noteAnyFix({ lat: fix.lat, lng: fix.lng, accuracy_m: fix.accuracy_m });
      if (!isUsableOwnFix(fix)) return;
      const routeState = useRouteStore.getState();
      routeState.setCurrentLocation(fix);
      routeState.setLastValidLocation(fix);
      // the ride recorder takes the same trusted fixes (1 Hz)
      rideRecorder.onOwnFix(fix);
      bump('fixes.accepted');
      noteFix(fix.accuracy_m ?? 0, fix.spoof_flag === true, active?.service.gpsWeak === true);
      noteTick(active?.service.lastHeld === true);
    },
  );

  const service = new TrackingService({
    ekf,
    sensors,
    publisher,
    hlc,
    rawGps: USE_RAW_GPS,
    ekfInitialized,
    // M2.3: keep measuring while held + ease out of the hold (flag, default ON).
    holdFix: flag('tracking.holdFix'),
    // C1: publish the state at tick time, not at the last fix.
    predictPublish: flag('tracking.predictPublish'),
    // Escape hatches (item 0): each restores the pre-APK behaviour when OFF.
    realDt: flag('tracking.realDt'),
    cleanInput: flag('tracking.cleanInput'),
    maxPredictionAgeMs: 3000,
    onMockLocation: noteMockLocation,
  });
  active = { groupId, uid, service };

  // The crew's positions: subscribe to the server room and seed the last known
  // ones, so the map is not empty when the rider joins.
  //
  // This runs BEFORE tracking starts, and unconditionally: it used to sit after
  // the tracking start, which returns early when the start succeeds — so a
  // successfully started ride never subscribed, and the live pill sat on OFFLINE
  // with no crew positions on the map.
  useRidersStore.getState().subscribe(groupId);
  // Our own dot is drawn from tracking, never from a crew seed. Drop any stale
  // copy of ourselves (previous session / echo) so the map cannot show two of us.
  useRidersStore.getState().removeRider(uid);
  publisher
    .fetchGroupLastKnown(groupId)
    .then((docs) => useRidersStore.getState().seedRiders(withoutOwnRider(docs, uid)))
    .catch((e: unknown) => {
      warn('[rideTracking] Rider seed failed:', e);
    });

  // Prefer background tracking; fall back to foreground when the native
  // background module is unavailable (permissions, platform limits).
  try {
    const started = await service.start(true);
    if (started) return;
    warn('[rideTracking] Background tracking unavailable; falling back to foreground.');
    const fgStarted = await service.start(false);
    if (!fgStarted) {
      warn('[rideTracking] TrackingService.start failed (foreground too).');
    }
    // The usual reason is that Android's "Allow all the time" is off, and
    // Android gives no dialog for it — so say so and let the caller show the
    // sheet that opens the settings.
    try {
      const always = await hasAlwaysLocation();
      if (!always) {
        opts.onBackgroundUnavailable?.();
      } else {
        useToastStore.getState().push('Background location unavailable — using foreground tracking', 'warn');
      }
    } catch {
      useToastStore.getState().push('Background location unavailable — using foreground tracking', 'warn');
    }
  } catch (err: unknown) {
    warn('[rideTracking] TrackingService.start failed:', err);
  }
}

/** Test hook: forget the current tracking (the module is a singleton). */
export function __resetRideTrackingForTests(): void {
  stopRideTracking();
  lastAnyFix = null;
}

/** Stop tracking (the ride ended, or the rider left it). */
export function stopRideTracking(): void {
  const current = active;
  active = null;
  if (!current) return;
  current.service.stop().catch((err: unknown) => {
    warn('[rideTracking] TrackingService.stop failed:', err);
  });
  useRidersStore.getState().unsubscribe();
}
