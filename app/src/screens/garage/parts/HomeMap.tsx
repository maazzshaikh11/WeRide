import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { AppState, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import MapLibreGL from '@maplibre/maplibre-react-native';
import { OLA_MAPS_CLIENT_KEY } from '@env';
import { loadOlaStyle } from '../../../services/olaStyle';
import type { Position } from '../../../utils/myPosition';

/** A live map only while Home is visible; the native puck owns its location updates. */
export interface HomeMapHandle { recenter: () => void }
const HomeMap = forwardRef<HomeMapHandle, { position: Position | null | undefined; focused: boolean; onRetry?: () => void; onMapPress?: () => void }>(function HomeMap({ position, focused, onRetry, onMapPress }, ref) {
  const { height } = useWindowDimensions();
  const mapPadding = Math.round(height * 0.58);
  const [style, setStyle] = useState<string | null>(null);
  const [styleAttempt, setStyleAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  const [active, setActive] = useState(AppState.currentState == null || AppState.currentState === 'active');
  const [follow, setFollow] = useState(true);
  // Let native follow own the camera. A second setCamera could jump back
  // to the old weather position during a pan or when recentering.
  const [cameraGeneration, setCameraGeneration] = useState(0);
  const recenter = useCallback(() => {
    setFollow(true);
    setCameraGeneration((n) => n + 1);
  }, []);
  const hadFix = useRef(!!position);
  useEffect(() => {
    if (!hadFix.current && position && follow) setCameraGeneration((n) => n + 1);
    hadFix.current = !!position;
  }, [position, follow]);
  useImperativeHandle(ref, () => ({ recenter }), [recenter]);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => setActive(state === 'active'));
    return () => sub.remove();
  }, []);
  useEffect(() => {
    if (!focused || !active) return undefined;
    let alive = true;
    loadOlaStyle('default-dark-standard', OLA_MAPS_CLIENT_KEY)
      .then((next) => { if (alive) { setStyle(JSON.stringify(next)); setFailed(false); } })
      .catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, [focused, active, styleAttempt]);
  if (!focused || !active) return <View style={StyleSheet.absoluteFill} />;
  const actionTop = Math.round(height * 0.26);
  if (!style) return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: '#25211f', paddingTop: actionTop, alignItems: 'center' }]}>
      <Text style={{ color: '#fff', padding: 10 }} onPress={failed ? () => {
        setFailed(false);
        setStyleAttempt((n) => n + 1);
      } : undefined}>{failed ? 'Map unavailable · Retry' : 'Loading map…'}</Text>
    </View>
  );
  return (
    <View style={StyleSheet.absoluteFill}>
      <MapLibreGL.MapView
        style={StyleSheet.absoluteFill}
        mapStyle={style}
        preferredFramesPerSecond={60}
        compassEnabled={false}
        onPress={onMapPress}
        onRegionDidChange={(event) => {
          const properties = event?.properties as { isUserInteraction?: boolean; animated?: boolean } | undefined;
          if (properties?.isUserInteraction) setFollow(false);
        }}
      >
        {/* Native defaultSettings are read once. Use a country overview while
            locating, then initialize the camera at the first fix unless panned. */}
        <MapLibreGL.Camera
          key={cameraGeneration}
          defaultSettings={{
            centerCoordinate: position ? [position.lng, position.lat] : [78.96, 20.59],
            zoomLevel: position ? 16 : 3,
            padding: { paddingBottom: mapPadding },
          }}
          padding={{ paddingBottom: mapPadding }}
          followUserLocation={!!position && follow}
          followZoomLevel={16}
        />
        {position ? <MapLibreGL.UserLocation visible renderMode="native" androidRenderMode="normal" androidPreferredFramesPerSecond={20} /> : null}
      </MapLibreGL.MapView>
      {!position ? (
        <Text accessibilityRole={position === null ? 'button' : undefined}
          onPress={position === null ? onRetry : undefined}
          style={{ position: 'absolute', top: actionTop, alignSelf: 'center', color: '#fff', backgroundColor: '#24201d', padding: 10, borderRadius: 10 }}>
          {position === null ? 'Location unavailable · Retry' : 'Finding your location…'}
        </Text>
      ) : !follow ? (
        <Text accessibilityRole="button" accessibilityLabel="Recenter map on my location" onPress={recenter}
          style={{ position: 'absolute', right: 16, top: actionTop, color: '#171310', backgroundColor: '#fff', overflow: 'hidden', borderRadius: 20, paddingHorizontal: 14, paddingVertical: 10 }}>My location</Text>
      ) : null}
    </View>
  );
});
export default React.memo(HomeMap);
