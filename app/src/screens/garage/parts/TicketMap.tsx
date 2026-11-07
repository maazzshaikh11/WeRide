/**
 * The map header of a ride ticket.
 *
 * A real **Ola Static Maps** image (fetched through our server so the key never reaches the
 * device) in bounds mode, with the route drawn on top by us: dark casing + brand line + start
 * and end dots. Drawing it ourselves keeps the route unmistakably ours (Ola's own path line is
 * the same orange as its roads) and crisp at every screen density.
 *
 * The requested bounds are expanded so their Mercator aspect matches the card, so the image
 * fills the card exactly and our projection lines up with the streets.
 *
 * Fallback: the on-device `MapSketch` while the image loads, when signed out, or if it fails —
 * the card never shows a blank.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { Image, LayoutChangeEvent, PixelRatio, StyleSheet, View } from 'react-native';
import Svg, { Circle, Polyline } from 'react-native-svg';
import { MapSketch } from '../../../ui';
import { ROUTING_BASE_URL } from '../../../services/endpoints';
import { getIdToken } from '../../../services/idToken';
import { useTheme } from '../../../theme/ThemeProvider';
import type { LatLng } from '../../../utils/mapFit';

const MAX_POINTS = 50;
const MAX_SIZE = 800; // server cap
const MIN_SPAN = 5e-5; // ≈ 320 m: a short ride still reads as a map, not a street close-up
const PAD = 1.25; // breathing room for the start / end dots

export interface Bbox {
  minLng: number;
  minLat: number;
  maxLng: number;
  maxLat: number;
}

const X = (lng: number) => (lng * Math.PI) / 180;
const Y = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
const lngOf = (x: number) => (x * 180) / Math.PI;
const latOf = (y: number) => ((2 * Math.atan(Math.exp(y)) - Math.PI / 2) * 180) / Math.PI;

/** Route bounds expanded so their Mercator aspect equals the card's (`width / height`). */
export function routeBbox(points: LatLng[], aspect: number): Bbox | null {
  const usable = points.filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng));
  if (usable.length < 2 || !(aspect > 0)) return null;
  const xs = usable.map((p) => X(p.lng));
  const ys = usable.map((p) => Y(p.lat));
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
  const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  let dx = Math.max(Math.max(...xs) - Math.min(...xs), MIN_SPAN);
  let dy = Math.max(Math.max(...ys) - Math.min(...ys), MIN_SPAN);
  if (dx / dy < aspect) dx = dy * aspect;
  else dy = dx / aspect;
  dx *= PAD;
  dy *= PAD;
  return {
    minLng: lngOf(cx - dx / 2),
    minLat: latOf(cy - dy / 2),
    maxLng: lngOf(cx + dx / 2),
    maxLat: latOf(cy + dy / 2),
  };
}

/** Project the route into card coordinates — the same linear Mercator fit the image uses. */
export function projectRoute(points: LatLng[], box: Bbox, width: number, height: number): { x: number; y: number }[] {
  const minX = X(box.minLng);
  const maxY = Y(box.maxLat);
  const spanX = X(box.maxLng) - minX || 1;
  const spanY = maxY - Y(box.minLat) || 1;
  return points.map((p) => ({
    x: ((X(p.lng) - minX) / spanX) * width,
    y: ((maxY - Y(p.lat)) / spanY) * height,
  }));
}

/** Evenly spaced sample of the polyline; keeps the SVG light on long recorded tracks. */
export function sampleRoute(points: LatLng[]): LatLng[] {
  const usable = points.filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng));
  if (usable.length <= MAX_POINTS) return usable;
  const step = Math.ceil(usable.length / MAX_POINTS);
  const sampled = usable.filter((_, i) => i % step === 0);
  if (sampled[sampled.length - 1] !== usable[usable.length - 1]) sampled.push(usable[usable.length - 1]);
  return sampled;
}

/** The proxy URL for one thumbnail. Exported for tests. */
export function staticMapUrl(box: Bbox, widthPx: number, heightPx: number, scheme: 'light' | 'dark'): string | null {
  if (widthPx < 50 || heightPx < 50) return null;
  const bbox = [box.minLng, box.minLat, box.maxLng, box.maxLat].map((n) => n.toFixed(6)).join(',');
  return `${ROUTING_BASE_URL}/staticmap?bbox=${bbox}&w=${Math.round(widthPx)}&h=${Math.round(heightPx)}&style=${scheme}`;
}

export default function TicketMap({ points, height = 158 }: { points: LatLng[]; height?: number }) {
  const { colors, scheme } = useTheme();
  const [width, setWidth] = useState(0);
  const [token, setToken] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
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

  const route = useMemo(() => sampleRoute(points), [points]);
  const box = useMemo(() => (width > 0 ? routeBbox(route, width / height) : null), [route, width, height]);

  // Ask for device pixels (capped), not dp: the line and labels stay sharp.
  const ratio = PixelRatio.get();
  const pxW = width > 0 ? Math.min(MAX_SIZE, Math.round(width * ratio)) : 0;
  const pxH = pxW > 0 ? Math.max(50, Math.round((pxW * height) / width)) : 0;

  const uri = token && box && pxW > 0 ? staticMapUrl(box, pxW, pxH, scheme === 'dark' ? 'dark' : 'light') : null;
  const overlay = useMemo(
    () => (box && loaded ? projectRoute(route, box, width, height) : []),
    [box, loaded, route, width, height],
  );

  const onLayout = (e: LayoutChangeEvent) => {
    const w = Math.round(e.nativeEvent.layout.width);
    if (w > 0 && Math.abs(w - width) > 2) setWidth(w);
  };

  const showImage = !!uri && loaded && !failed;
  const poly = overlay.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const start = overlay[0];
  const end = overlay[overlay.length - 1];

  return (
    <View
      style={{ height, overflow: 'hidden' }}
      onLayout={onLayout}
      testID="ticket-map"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {!showImage ? <MapSketch points={route} height={height} /> : null}

      {uri && !failed ? (
        <Image
          source={{ uri, headers: token ? { Authorization: `Bearer ${token}` } : undefined }}
          style={[StyleSheet.absoluteFill, { opacity: loaded ? 1 : 0 }]}
          resizeMode="cover"
          onLoad={() => setLoaded(true)}
          onError={() => setFailed(true)}
          testID="ticket-map-image"
        />
      ) : null}

      {showImage && overlay.length > 1 ? (
        <Svg style={StyleSheet.absoluteFill} pointerEvents="none">
          <Polyline
            points={poly}
            fill="none"
            stroke={colors.bg}
            strokeOpacity={0.7}
            strokeWidth={7}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <Polyline
            points={poly}
            fill="none"
            stroke={colors.pri}
            strokeWidth={4}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <Circle cx={start.x} cy={start.y} r={5} fill={colors.ok} stroke={colors.bg} strokeWidth={2} />
          <Circle cx={end.x} cy={end.y} r={5.5} fill={colors.bad} stroke={colors.bg} strokeWidth={2} />
        </Svg>
      ) : null}
    </View>
  );
}
