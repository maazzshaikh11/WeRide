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

export function usablePoint(lat: number, lng: number, accuracy?: number): boolean {
  return !(lat === 0 && lng === 0) && Number.isFinite(lat) && Math.abs(lat) <= 90 &&
    Number.isFinite(lng) && Math.abs(lng) <= 180 &&
    accuracy != null && Number.isFinite(accuracy) && accuracy > 0 && accuracy <= MAX_PLATFORM_ACCURACY_M;
}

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

/**
 * Ask the OS for the best current fix we can get quickly.
 *
 * `getCurrentPosition` gives one sample, and the first sample indoors or under a
 * canopy is often 30-80 m off. Google-class behaviour is to refine: take up to
 * three samples inside the timeout and keep the most accurate one, stopping early
 * once a fix is good enough (<= GOOD_ACCURACY_M). `maximumAge: 0` forbids the
 * cached position that made the old "current location" jump.
 */
export async function bestPlatformFix(timeoutMs = 6000): Promise<Position | null> {
  const deadline = Date.now() + timeoutMs;
  let best: (Position & { accuracyM: number }) | null = null;
  for (let attempt = 0; attempt < 3 && Date.now() < deadline; attempt += 1) {
    if (attempt > 0) {
      if (deadline - Date.now() <= 700) break;
      await new Promise((r) => setTimeout(r, 700));
    }
    const budget = Math.min(3000, deadline - Date.now());
    if (budget <= 0) break;
    const one = await new Promise<(Position & { accuracyM: number }) | null>((resolve) => {
      let done = false;
      const finish = (p: (Position & { accuracyM: number }) | null) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve(p);
      };
      const timer = setTimeout(() => finish(null), budget);
      try {
        Geolocation.getCurrentPosition(
          (pos: { timestamp?: number; coords: { latitude: number; longitude: number; accuracy?: number } }) => {
            const accuracy = pos.coords.accuracy;
            const age = pos.timestamp == null ? 0 : Date.now() - pos.timestamp;
            if (!Number.isFinite(age) || age < -1000 || age > 5000 ||
                accuracy == null || !usablePoint(pos.coords.latitude, pos.coords.longitude, accuracy)) {
              finish(null);
              return;
            }
            finish({
              lat: pos.coords.latitude,
              lng: pos.coords.longitude,
              accuracyM: accuracy,
            });
          },
          () => finish(null),
          // A recent network-assisted fix can work indoors when a fresh GPS
          // lock cannot. Keep the same accuracy limit and never use old fixes.
          { enableHighAccuracy: attempt === 0, timeout: budget, maximumAge: attempt === 0 ? 0 : 5000 },
        );
      } catch {
        finish(null);
      }
    });
    if (one && (!best || one.accuracyM < best.accuracyM)) best = one;
    if (best && best.accuracyM <= GOOD_ACCURACY_M) break;
  }
  return best ? { lat: best.lat, lng: best.lng } : null;
}

/** A fix at least this good ends the refinement early. */
export const GOOD_ACCURACY_M = 20;

/**
 * "Use my current location" — the OS first, which is what Google Maps does.
 *
 * The old order preferred the app's own EKF fix whenever its timestamp was fresh.
 * That timestamp is fresh every tick even while the stationary hold is freezing
 * the published position, so the meeting point could be the place the rider was
 * standing minutes ago. A fresh EKF fix is now only the fallback when the OS
 * cannot answer.
 */
export async function getMyPosition(timeoutMs = 8000): Promise<Position | null> {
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

  const platform = await bestPlatformFix(Math.min(timeoutMs, 6000));
  if (platform) return platform;

  // The OS could not answer (no lock, GPS off): a very recent own fix is still
  // better than nothing, and the caller labels it as a position, not a guess.
  const known = useRouteStore.getState().lastValidLocation;
  if (known && !known.spoof_flag && usablePoint(known.lat, known.lng, known.accuracy_m) && isFreshFix(known.timestamp_hlc)) {
    return { lat: known.lat, lng: known.lng };
  }
  return null;
}
