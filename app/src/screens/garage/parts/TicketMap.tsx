/**
 * The map header of a ride ticket.
 *
 * Primary: a real **Ola Static Maps** image of the route (start pin, destination pin, route
 * path), fetched through our server proxy so the API key never reaches the device. The image
 * is cached by URL, so re-opening a ride is free.
 *
 * Fallback: the on-device `MapSketch` (same route geometry) while the image loads, when
 * there is no signed-in token, or if the request fails — the card never shows a blank.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { Image, View, LayoutChangeEvent } from 'react-native';
import { MapSketch } from '../../../ui';
import { ROUTING_BASE_URL } from '../../../services/endpoints';
import { getIdToken } from '../../../services/idToken';
import { useTheme } from '../../../theme/ThemeProvider';
import type { LatLng } from '../../../utils/mapFit';

const MAX_POINTS = 50;

/** Evenly spaced sample of the polyline, `lng,lat` pairs joined with `|`. */
export function staticMapPath(points: LatLng[]): string | null {
  const usable = points.filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng));
  if (usable.length < 2) return null;
  const step = Math.max(1, Math.ceil(usable.length / MAX_POINTS));
  const sampled = usable.filter((_, i) => i % step === 0);
  if (sampled[sampled.length - 1] !== usable[usable.length - 1]) sampled.push(usable[usable.length - 1]);
  return sampled.map((p) => `${p.lng.toFixed(5)},${p.lat.toFixed(5)}`).join('|');
}

/** The proxy URL for one thumbnail. Exported for tests. */
export function staticMapUrl(points: LatLng[], width: number, height: number, scheme: 'light' | 'dark'): string | null {
  const path = staticMapPath(points);
  if (!path || width < 50) return null;
  const qs = [
    `path=${encodeURIComponent(path)}`,
    `w=${Math.round(width)}`,
    `h=${Math.round(height)}`,
    `style=${scheme}`,
    `marker=${encodeURIComponent(`${points[0].lng.toFixed(5)},${points[0].lat.toFixed(5)}|green`)}`,
    `marker=${encodeURIComponent(`${points[points.length - 1].lng.toFixed(5)},${points[points.length - 1].lat.toFixed(5)}|red`)}`,
  ].join('&');
  return `${ROUTING_BASE_URL}/staticmap?${qs}`;
}

export default function TicketMap({ points, height = 158 }: { points: LatLng[]; height?: number }) {
  const { scheme } = useTheme();
  const [width, setWidth] = useState(0);
  const [token, setToken] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    getIdToken()
      .then((t) => {
        if (alive) setToken(t);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  const uri = useMemo(
    () => (token && width > 0 ? staticMapUrl(points, width, height, scheme === 'dark' ? 'dark' : 'light') : null),
    [token, width, height, points, scheme],
  );

  const onLayout = (e: LayoutChangeEvent) => {
    const w = Math.round(e.nativeEvent.layout.width);
    if (w > 0 && Math.abs(w - width) > 2) setWidth(w);
  };

  return (
    <View style={{ height, overflow: 'hidden' }} onLayout={onLayout} testID="ticket-map" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {uri && !failed ? (
        <Image
          source={{ uri, headers: token ? { Authorization: `Bearer ${token}` } : undefined }}
          style={{ width: width || '100%', height }}
          resizeMode="cover"
          onError={() => setFailed(true)}
          testID="ticket-map-image"
        />
      ) : (
        // Keeps the real route geometry on screen: loading, signed out, or image failed.
        <MapSketch points={points} height={height} />
      )}
    </View>
  );
}
