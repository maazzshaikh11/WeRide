// react-native-geolocation-service ships an ambient `declare module` d.ts but
// no "types" entry in package.json, so TS7016 fires. Minimal ambient shim with
// the exact API surface this app uses (matches the package's documented d.ts).
declare module 'react-native-geolocation-service' {
  export interface GeoCoordinates {
    latitude: number;
    longitude: number;
    accuracy: number;
    altitude: number | null;
    heading: number | null;
    speed: number | null;
  }
  export interface GeoPosition {
    coords: GeoCoordinates;
    timestamp: number;
  }
  export interface GeoError {
    code: number;
    message: string;
  }
  export interface GeoWatchOptions {
    enableHighAccuracy?: boolean;
    distanceFilter?: number;
    interval?: number;
    fastestInterval?: number;
    timeout?: number;
    maximumAge?: number;
    showLocationDialog?: boolean;
    forceRequestLocation?: boolean;
    forceLocationManager?: boolean;
    locationProvider?: 'auto' | 'network' | 'gps';
  }
  export function watchPosition(
    success: (position: GeoPosition) => void,
    error?: (error: GeoError) => void,
    options?: GeoWatchOptions,
  ): number;
  export function clearWatch(watchID: number): void;
  /** v5 API: resolves with the grant result ('granted' | 'denied' | …). */
  export function requestAuthorization(
    authorizationLevel: 'always' | 'whenInUse',
  ): Promise<'granted' | 'denied' | 'restricted' | 'unspecified'>;
  export function getCurrentPosition(
    success: (position: GeoPosition) => void,
    error?: (error: GeoError) => void,
    options?: GeoWatchOptions,
  ): void;
}
