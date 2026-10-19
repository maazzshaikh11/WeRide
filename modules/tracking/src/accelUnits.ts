/**
 * Accelerometer unit normalisation.
 *
 * `react-native-sensors` does NOT normalise units across platforms:
 *   - iOS: values come straight from `CMMotionManager` and are in units of
 *     standard gravity (g) — see ios/RNSensorsAccelerometer.m in the library.
 *   - Android: values come straight from `SensorEvent.values` and are in
 *     metres per second squared (m/s²) — see src/main/.../RNSensor.java.
 *
 * The attitude/fusion pipeline (attitude.ts) and the EKF expect m/s², so iOS
 * samples must be multiplied by standard gravity before they are used.
 *
 * This module is pure (no React Native import) so it can be unit-tested on
 * Node. The platform string is supplied by the caller (the app passes
 * `Platform.OS`), keeping SensorStream itself free of native imports.
 */

/** Standard gravity (m/s²). Matches the constant used by the attitude filter. */
export const STANDARD_GRAVITY = 9.80665;

/**
 * Scale factor that converts raw `react-native-sensors` accelerometer values
 * to m/s² for the given platform.
 *
 * @param platformOs `Platform.OS` — 'ios' | 'android' | 'web' | 'windows' | 'macos'
 * @returns 9.80665 on iOS (g → m/s²), 1 on everything else (already m/s²).
 */
export function accelUnitScale(platformOs: string): number {
  return platformOs === 'ios' ? STANDARD_GRAVITY : 1;
}
