/**
 * The "Ride in progress" foreground service (Android).
 *
 * Android kills a backgrounded app within minutes. When that happens the rider's
 * position stops flowing and the crew sees them as gone — the exact "rider
 * disconnected" complaint from the ride test. A foreground service keeps the
 * process alive and shows the rider one honest, ongoing notification: this ride
 * is being tracked.
 *
 * It is a no-op where the module is missing (iOS) and never throws: a notification
 * must never break a ride.
 */
import { DeviceEventEmitter, NativeModules } from 'react-native';

interface RideServiceNative {
  start: (title: string, body: string) => void;
  stop: () => void;
  setRideActive?: (active: boolean) => void;
}

function native(): RideServiceNative | null {
  // The module only exists on Android; everywhere else this is simply null.
  return (NativeModules as { WeRideRideService?: RideServiceNative } | undefined)?.WeRideRideService ?? null;
}

/** Keeps the ride alive in the background with an ongoing notification. */
export function startRideService(title = 'Ride in progress', body = 'WeRide is tracking this ride so your crew can see you'): void {
  try {
    native()?.start(title, body);
  } catch {
    // Never let a notification break the ride.
  }
}

/** Stops the service when the ride is over or the rider leaves. */
export function stopRideService(): void {
  try {
    native()?.stop();
  } catch {
    // ignore
  }
}

/** Allows Android to shrink the Live map into PiP while a live ride is on screen. */
export function setRidePiPActive(active: boolean): void {
  try {
    native()?.setRideActive?.(active);
  } catch {
    // A device without PiP keeps normal background tracking.
  }
}

/** True while Android is showing the app in a picture-in-picture window. */
export function onRidePiPChanged(listener: (isInPiP: boolean) => void) {
  return DeviceEventEmitter.addListener('WeRideRidePiP', listener);
}
