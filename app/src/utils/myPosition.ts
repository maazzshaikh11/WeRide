/**
 * The rider's current position, once: the Ride tab's weather and the Plan flow's "starting from". Prefers
 * the live-ride store's last good fix when it is recent, otherwise asks the OS.
 *
 * If the location permission is not granted yet, it is requested here (one plain native dialog). A rider
 * who joined with a crew code never went through the onboarding's permission step, and "We couldn't find
 * your location" with no way forward is a dead end.
 *
 * Both sources are checked for quality. On device the meeting point came out
 * 300-400 m off because a fix that was minutes old was used as if it were
 * current, and a platform "fix" was accepted without looking at its accuracy
 * (a cached cell/wifi position can be kilometres off).
 */
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore the package ships no type declarations
import Geolocation from 'react-native-geolocation-service';
import { useRouteStore } from '@routing/client/routeStore';
import { getPermissionStatus, requestPermission } from '../services/permissionsService';
import { extractHlcPhysical } from '../screens/map/overlays/riderMarkerState';

/** Label when a position cannot be reverse-geocoded to a place name. */
export const MY_LOCATION_FALLBACK = 'My location';

/** A live fix older than this is stale: the rider has moved since. */
export const MAX_FIX_AGE_MS = 30_000;

/** A platform fix worse than this (metres) is not a position. */
export const MAX_PLATFORM_ACCURACY_M = 100;

export interface Position {
  lat: number;
  lng: number;
}

/** True when the fix is recent enough to stand in for "where I am now". */
export function isFreshFix(timestampHlc: string | undefined, nowMs: number = Date.now()): boolean {
  if (!timestampHlc) return false;
  const physical = extractHlcPhysical(timestampHlc);
  if (physical == null) return false;
  const age = nowMs - physical;
  return age >= 0 && age <= MAX_FIX_AGE_MS;
}

export async function getMyPosition(timeoutMs = 8000): Promise<Position | null> {
  const known = useRouteStore.getState().lastValidLocation;
  if (
    known &&
    Number.isFinite(known.lat) &&
    Number.isFinite(known.lng) &&
    isFreshFix(known.timestamp_hlc)
  ) {
    return { lat: known.lat, lng: known.lng };
  }

  // No location permission yet (a rider who joined with a code skipped the
  // onboarding's permission step): ask the OS — one native dialog — then try.
  try {
    const status = await getPermissionStatus('location');
    if (status !== 'granted') {
      const asked = await requestPermission('location', { always: false });
      if (asked !== 'granted') return null;
    }
  } catch {
    return null;
  }

  return new Promise((resolve) => {
    let done = false;
    const finish = (p: Position | null) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(p);
    };
    const timer = setTimeout(() => finish(null), timeoutMs + 500);
    try {
      Geolocation.getCurrentPosition(
        (pos: { coords: { latitude: number; longitude: number; accuracy?: number } }) => {
          const accuracy = pos.coords.accuracy;
          // A cached or network "fix" can be kilometres off: it is not a position.
          if (accuracy != null && Number.isFinite(accuracy) && accuracy > MAX_PLATFORM_ACCURACY_M) {
            finish(null);
            return;
          }
          finish({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        },
        () => finish(null),
        { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 15_000 },
      );
    } catch {
      finish(null);
    }
  });
}
