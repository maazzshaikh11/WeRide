import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { AppState, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import MapLibreGL, { type CameraRef } from '@maplibre/maplibre-react-native';
import { OLA_MAPS_CLIENT_KEY } from '@env';
import { loadOlaStyle } from '../../../services/olaStyle';
import type { Position } from '../../../utils/myPosition';

/** A live map only while Home is visible; the native puck owns its location updates. */
export interface HomeMapHandle { recenter: () => void }
const HomeMap = forwardRef<HomeMapHandle, { position: Position | null | undefined; focused: boolean; onMapPress?: () => void }>(function HomeMap({ position, focused, onMapPress }, ref) {
  const { height } = useWindowDimensions();
  const mapPadding = Math.round(height * 0.58);
  const [style, setStyle] = useState<Record<string, unknown> | null>(null);
  const [failed, setFailed] = useState(false);
  const [active, setActive] = useState(AppState.currentState == null || AppState.currentState === 'active');
  const [follow, setFollow] = useState(true);
  const camera = useRef<CameraRef | null>(null);
  const recenter = useCallback(() => {
    setFollow(true);
    if (position) camera.current?.setCamera?.({ centerCoordinate: [position.lng, position.lat], zoomLevel: 16, padding: { paddingBottom: mapPadding }, animationDuration: 350 });
  }, [position, mapPadding]);
  useImperativeHandle(ref, () => ({ recenter }), [recenter]);
  useEffect(() => {
    if (!style || !position || !focused || !active || !follow) return;
    camera.current?.setCamera?.({ centerCoordinate: [position.lng, position.lat], zoomLevel: 16, padding: { paddingBottom: mapPadding }, animationDuration: 350 });
  }, [style, position, focused, active, follow, mapPadding]);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => setActive(state === 'active'));
    return () => sub.remove();
  }, []);
  useEffect(() => {
    if (!focused || !active) return undefined;
    let alive = true;
    loadOlaStyle('default-dark-standard', OLA_MAPS_CLIENT_KEY)
      .then((next) => { if (alive) { setStyle(next); setFailed(false); } })
      .catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, [focused, active]);
  if (!focused || !active) return <View style={StyleSheet.absoluteFill} />;
  if (!style) return <View style={[StyleSheet.absoluteFill, { backgroundColor: '#25211f', justifyContent: 'center', alignItems: 'center' }]}><Text style={{ color: '#fff' }}>{failed ? 'Map unavailable' : 'Loading map…'}</Text></View>;
  return (
    <View style={StyleSheet.absoluteFill}>
      <MapLibreGL.MapView
        style={StyleSheet.absoluteFill}
        mapStyle={style}
        preferredFramesPerSecond={30}
        compassEnabled={false}
        onPress={onMapPress}
        onRegionDidChange={(event) => {
          const properties = event?.properties as { isUserInteraction?: boolean; animated?: boolean } | undefined;
          if (properties?.isUserInteraction && !properties.animated) setFollow(false);
        }}
      >
        <MapLibreGL.Camera ref={camera} defaultSettings={position ? { centerCoordinate: [position.lng, position.lat], zoomLevel: 16, padding: { paddingBottom: mapPadding } } : undefined} padding={{ paddingBottom: mapPadding }} followUserLocation={!!position && follow} followZoomLevel={16} />
        {position ? <MapLibreGL.UserLocation visible renderMode="native" androidRenderMode="normal" androidPreferredFramesPerSecond={20} /> : null}
      </MapLibreGL.MapView>
      {!position ? <Text style={{ position: 'absolute', bottom: 35, alignSelf: 'center', color: '#fff', backgroundColor: '#24201d', padding: 8, borderRadius: 10 }}>Location unavailable</Text> : null}
      {position && !follow ? <Text accessibilityRole="button" accessibilityLabel="Recenter map on my location" onPress={recenter} style={{ position: 'absolute', right: 16, bottom: 38, color: '#171310', backgroundColor: '#fff', overflow: 'hidden', borderRadius: 20, paddingHorizontal: 14, paddingVertical: 10 }}>My location</Text> : null}
    </View>
  );
});
export default HomeMap;
