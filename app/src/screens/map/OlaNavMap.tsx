/**
 * OlaNavMap — "Immersive / On-Route Navigation View" on Ola Maps (Krutrim) tiles.
 *
 * Replicates Google-Maps driving mode on Ola Maps vector tiles rendered by
 * @maplibre/maplibre-react-native:
 *   - locked close zoom (17.5)
 *   - 3D tilt (pitch 55°)
 *   - camera bearing rotates to the direction of travel (vehicle points "up")
 *   - continuous smooth auto-centering on live GPS
 *   - drag pauses auto-follow; a button re-engages navigation mode
 *
 * Ola Maps authentication: api_key must be a query parameter on EVERY request,
 * including the tile/glyph URLs *inside* the style JSON — and MapLibre RN has
 * no transformRequest hook (maplibre-react-native#415), so this component
 * fetches the style JSON and injects the key itself before handing it to the
 * map. The style JSON is cached per (styleName, apiKey) for the session.
 *
 * Env vars (app/.env via react-native-dotenv):
 *   OLA_MAPS_API_KEY=<key from cloud.olakrutrim.com>
 */

import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ActivityIndicator,
  PermissionsAndroid,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import MapLibreGL, { CameraRef } from '@maplibre/maplibre-react-native';
import Geolocation, {
  GeoError,
  GeoPosition,
} from 'react-native-geolocation-service';
import { loadOlaStyle } from '../../services/olaStyle';

export const DEFAULT_STYLE = 'default-light-standard'; // or 'default-dark-standard'

/** Navigation camera tuning (Google driving-mode-like defaults). */
const NAV_ZOOM = 17.5; // locked close-up zoom
const NAV_PITCH = 55; // 3D tilt in degrees (MapLibre max is 60)
const NAV_ANIMATION_MS = 400; // camera re-tween per position update
const MIN_HEADING_DIST_M = 6; // fixes closer than this don't rotate bearing
const MIN_HEADING_SPEED = 1.0; // m/s; below this keep last bearing (idle at lights)
const HEADING_SMOOTHING = 0.45; // low-pass factor toward the new bearing

type LatLng = {latitude: number; longitude: number};

interface OlaNavMapProps {
  apiKey: string; // YOUR_OLA_MAPS_API_KEY
  styleName?: string; // Ola style, e.g. 'default-dark-standard'
  initialRegion?: LatLng;
}

/* ------------------------------ geo helpers ------------------------------ */

/** Great-circle bearing from a→b in degrees, clockwise from true north. */
function bearingBetween(a: LatLng, b: LatLng): number {
  const rad = Math.PI / 180;
  const φ1 = a.latitude * rad;
  const φ2 = b.latitude * rad;
  const Δλ = (b.longitude - a.longitude) * rad;
  const y = Math.sin(Δλ) * Math.cos(φ2);
  const x =
    Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ);
  return (Math.atan2(y, x) / rad + 360) % 360;
}

function distanceMeters(a: LatLng, b: LatLng): number {
  const rad = Math.PI / 180;
  const dLat = (b.latitude - a.latitude) * rad;
  const dLng = (b.longitude - a.longitude) * rad;
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(s));
}

/** Shortest-path angle interpolation (handles the 350→10 wraparound). */
function lerpBearing(from: number, to: number, t: number): number {
  let delta = ((to - from + 540) % 360) - 180;
  return (from + delta * t + 360) % 360;
}

/* ------------------------------ geo helpers ------------------------------ */

export default function OlaNavMap({
  apiKey,
  styleName = DEFAULT_STYLE,
  initialRegion,
}: OlaNavMapProps) {
  const cameraRef = useRef<CameraRef>(null);

  // Authed style JSON state
  const [styleJson, setStyleJson] = useState<Record<string, unknown> | null>(
    null,
  );
  const [styleError, setStyleError] = useState<string | null>(null);

  // Navigation-follow state
  const [following, setFollowing] = useState(true);
  const [center, setCenter] = useState<LatLng | null>(
    initialRegion ?? null,
  );
  const [heading, setHeading] = useState(0);
  const [gpsError, setGpsError] = useState<string | null>(null);

  // Previous fix, needed for GPS-derived bearing (device heading is Android-only)
  const prevFix = useRef<{pos: LatLng; heading: number} | null>(null);
  const followingRef = useRef(following);
  followingRef.current = following;

  /* ---- load + auth-inject the Ola style (cached per style+key) ---- */
  useEffect(() => {
    let alive = true;
    loadOlaStyle(styleName, apiKey)
      .then(json => alive && setStyleJson(json))
      .catch(e => alive && setStyleError(e.message));
    return () => {
      alive = false;
    };
  }, [apiKey, styleName]);

  /* ---- push the camera to the desired nav state ---- */
  const applyNavCamera = useCallback(
    (c: LatLng, h: number) => {
      cameraRef.current?.setCamera({
        centerCoordinate: [c.longitude, c.latitude],
        zoomLevel: NAV_ZOOM,
        pitch: NAV_PITCH,
        heading: h,
        animationDuration: NAV_ANIMATION_MS,
        animationMode: 'easeTo',
      });
    },
    [],
  );

  /* ---- geolocation watch + bearing derivation ---- */
  useEffect(() => {
    let watchId = 0;
    let cancelled = false;

    const onError = (e: GeoError) => setGpsError(e.message);

    const onSuccess = (fix: GeoPosition) => {
      if (cancelled) {
        return;
      }
      setGpsError(null);
      const cur = {latitude: fix.coords.latitude, longitude: fix.coords.longitude};
      const prev = prevFix.current;
      let h = heading;
      if (prev) {
        const moved = distanceMeters(prev.pos, cur);
        // Rotate only while actually moving; freeze at idle so the puck holds bearing.
        const speed = fix.coords.speed; // m/s (null when unknown)
        const moving = speed == null ? moved >= MIN_HEADING_DIST_M : speed >= MIN_HEADING_SPEED;
        if (moving && moved >= MIN_HEADING_DIST_M) {
          h = lerpBearing(prev.heading, bearingBetween(prev.pos, cur), HEADING_SMOOTHING);
        }
      }
      prevFix.current = {pos: cur, heading: h};
      setHeading(h);
      setCenter(cur);
      if (followingRef.current) {
        applyNavCamera(cur, h);
      }
    };

    const start = async () => {
      if (Platform.OS === 'android') {
        const ok = await PermissionsAndroid.request(
          PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
          {title: 'Location needed', message: 'WeRide shows live turn-by-turn navigation on this map', buttonPositive: 'Allow'},
        );
        if (ok !== PermissionsAndroid.RESULTS.granted) {
          setGpsError('Location permission denied');
          return;
        }
      }
      // iOS: requires NSLocationWhenInUseUsageDescription in Info.plist (bundler warns otherwise).
      watchId = Geolocation.watchPosition(onSuccess, onError, {
        enableHighAccuracy: true,
        distanceFilter: 2,
        interval: 1000,
        timeout: 15000,
        maximumAge: 2000,
      });
    };
    start();
    return () => {
      cancelled = true;
      Geolocation.clearWatch(watchId);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [applyNavCamera]);

  const recenter = useCallback(() => {
    setFollowing(true);
    if (center) {
      applyNavCamera(center, heading);
    }
  }, [applyNavCamera, center, heading]);

  const mapStyle = styleJson;

  return (
    <View style={styles.container}>
      {styleError ? (
        <View style={styles.stateBox}>
          <Text style={styles.stateText}>{`Ola style error: ${styleError}`}</Text>
        </View>
      ) : !mapStyle ? (
        <View style={styles.stateBox}>
          <ActivityIndicator />
          <Text style={styles.stateText}>Loading Ola Maps style…</Text>
        </View>
      ) : (
        <MapLibreGL.MapView
          style={styles.map}
          mapStyle={mapStyle}
          logoEnabled={true}
          attributionEnabled={true}
          compassEnabled={false}
          // v10 has no onPanDrag: any region change by the USER (isUserInteraction,
          // not a camera animation) pauses navigation-following.
          onRegionWillChange={(f) => {
            if (f.properties.isUserInteraction && !f.properties.animated) {
              setFollowing(false);
            }
          }}
        >
          <MapLibreGL.Camera
            ref={cameraRef}
            // First-frame estimate before GPS arrives
            centerCoordinate={center ? [center.longitude, center.latitude] : [77.5946, 12.9716]}
            zoomLevel={NAV_ZOOM}
            pitch={NAV_PITCH}
            heading={heading}
            animationDuration={NAV_ANIMATION_MS}
          />
          <MapLibreGL.UserLocation
            visible
            showsUserHeadingIndicator={false}
            renderMode="native"
          />
        </MapLibreGL.MapView>
      )}

      {/* The vehicle 'up' chevron: with heading-aligned camera the puck always faces screen-up */}
      {!styleError && mapStyle && (
        <View style={styles.chevron} pointerEvents="none">
          <Text style={styles.chevronGlyph}>▲</Text>
        </View>
      )}

      {/* Resume-navigation button (48dp min touch target) */}
      {!following && (
        <Pressable style={styles.resume} onPress={recenter} hitSlop={8}>
          <Text style={styles.resumeText}>▶ Resume nav</Text>
        </Pressable>
      )}

      {gpsError && (
        <View style={styles.gpsWarn} pointerEvents="none">
          <Text style={styles.gpsWarnText}>{gpsError}</Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {flex: 1, backgroundColor: '#10131a'},
  map: {flex: 1},
  stateBox: {flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8, padding: 24},
  stateText: {color: '#9aa4b2', textAlign: 'center'},
  chevron: {position: 'absolute', top: '50%', left: '50%', marginLeft: -18, marginTop: -44},
  chevronGlyph: {fontSize: 36, color: '#4da3ff', textShadowColor: '#000', textShadowRadius: 3},
  resume: {
    position: 'absolute',
    right: 16,
    bottom: 32,
    minHeight: 48,
    paddingHorizontal: 20,
    borderRadius: 24,
    backgroundColor: '#1f78d3',
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 6,
  },
  resumeText: {color: '#fff', fontSize: 16, fontWeight: '600'},
  gpsWarn: {
    position: 'absolute',
    left: 12,
    right: 12,
    top: 12,
    backgroundColor: 'rgba(220,50,50,0.9)',
    borderRadius: 8,
    paddingVertical: 8,
    paddingHorizontal: 12,
  },
  gpsWarnText: {color: '#fff', textAlign: 'center'},
});
