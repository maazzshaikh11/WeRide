/**
 * The map header of a ride ticket.
 *
 * **Satellite imagery** (Ola's raster mosaic tiles, proxied so the key stays server-side), wide
 * enough to show context around the ride, with the route drawn on top by us: dark casing + brand
 * line + green start and red end dots.
 *
 * Ola's own satellite *style* is broken for Static Maps (HTTP 500 — its style.json points at
 * `/tmp/mosaic.json`), so the tiles are placed here instead: each card asks for the 2–6 tiles its
 * bounds need, and each tile is cached by URL and reused across cards. Zoom is capped at z14, the
 * deepest native satellite Ola serves.
 *
 * The requested bounds are expanded so their Mercator aspect matches the card, so the mosaic and
 * our route projection line up with the imagery.
 *
 * Fallback: the on-device `MapSketch` while tiles load, when signed out, or if they fail — the
 * card never shows a blank.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { Image, LayoutChangeEvent, StyleSheet, View } from 'react-native';
import Svg, { Circle, G, Path, Polyline } from 'react-native-svg';
import { MapSketch } from '../../../ui';
import { ROUTING_BASE_URL } from '../../../services/endpoints';
import { getIdToken } from '../../../services/idToken';
import { useTheme } from '../../../theme/ThemeProvider';
import type { LatLng } from '../../../utils/mapFit';

const MAX_POINTS = 50;
const TILE = 256;
/** Ola returns 258 px tiles: a 1 px buffer on every side (buffer=1&padding=2). */
const TILE_PAD = 1;
const MAX_Z = 14; // deepest native satellite zoom Ola serves
const MIN_SPAN = 5e-5; // ≈ 320 m: a short ride still reads as a map, not a street close-up
const PAD = 1.35; // a little context around the route, but zoomed in enough to read it

export interface Bbox {
  minLng: number;
  minLat: number;
  maxLng: number;
  maxLat: number;
}

export interface Tile {
  key: string;
  z: number;
  x: number;
  y: number;
  left: number;
  top: number;
  size: number;
}

const X = (lng: number) => (lng * Math.PI) / 180;
const Y = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
const lngOf = (x: number) => (x * 180) / Math.PI;
const latOf = (y: number) => ((2 * Math.atan(Math.exp(y)) - Math.PI / 2) * 180) / Math.PI;
/** Web Mercator row, 0 at the top of the world, 1 at the bottom. */
const rowOf = (lat: number) => 0.5 - Y(lat) / (2 * Math.PI);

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

/** Project the route into card coordinates — the same linear Mercator fit the tiles use. */
export function projectRoute(points: LatLng[], box: Bbox, width: number, height: number): { x: number; y: number }[] {
  const minX = X(box.minLng);
  const spanX = X(box.maxLng) - minX || 1;
  const topY = rowOf(box.maxLat);
  const spanY = rowOf(box.minLat) - topY || 1;
  return points.map((p) => ({
    x: ((X(p.lng) - minX) / spanX) * width,
    y: ((rowOf(p.lat) - topY) / spanY) * height,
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

/** Most tiles one card may fetch: beyond this, step the zoom down (sharper than a data blowout). */
const MAX_TILES = 9;

function tilesAt(box: Bbox, width: number, height: number, z: number): Tile[] {
  const world = TILE * 2 ** z;
  const left = ((box.minLng + 180) / 360) * world;
  const right = ((box.maxLng + 180) / 360) * world;
  const top = rowOf(box.maxLat) * world;
  const bottom = rowOf(box.minLat) * world;
  const scale = width / (right - left || 1);
  const out: Tile[] = [];
  for (let tx = Math.floor(left / TILE); tx <= Math.floor(right / TILE); tx++) {
    for (let ty = Math.floor(top / TILE); ty <= Math.floor(bottom / TILE); ty++) {
      out.push({
        key: `${z}/${tx}/${ty}`,
        z,
        x: tx,
        y: ty,
        // Each image carries a 1 px buffer, so its first content pixel is one tile-pixel up-left.
        left: (tx * TILE - TILE_PAD - left) * scale,
        top: (ty * TILE - TILE_PAD - top) * scale,
        size: (TILE + 2 * TILE_PAD) * scale,
      });
    }
  }
  return out;
}

/** Location pin (Material's place icon), tip anchored at (x, y): reads as "a place", not a dot. */
const PIN = 'M12 2C8.13 2 5 5.13 5 8.5c0 5.25 7 13.5 7 13.5s7-8.25 7-13.5C19 5.13 15.87 2 12 2z';

function Pin({ x, y, fill, outline }: { x: number; y: number; fill: string; outline: string }) {
  const s = 0.82; // 24-unit pin drawn ≈ 20 dp tall
  return (
    <G transform={`translate(${x - 12 * s} ${y - 22 * s}) scale(${s})`}>
      <Path d={PIN} fill={fill} stroke={outline} strokeWidth={1.8 / s} strokeLinejoin="round" />
      <Circle cx={12} cy={8.5} r={3.3} fill="#FFFFFF" />
    </G>
  );
}

/** The sharpest tiles covering `box` within the per-card budget, laid out in card coordinates. */
export function satelliteTiles(box: Bbox, width: number, height: number): Tile[] {
  if (!(width > 0) || !(height > 0)) return [];
  let tiles = tilesAt(box, width, height, MAX_Z);
  for (let z = MAX_Z - 1; z >= 6 && tiles.length > MAX_TILES; z--) tiles = tilesAt(box, width, height, z);
  return tiles;
}

export default function TicketMap({ points, height = 158 }: { points: LatLng[]; height?: number }) {
  const { colors } = useTheme();
  const [width, setWidth] = useState(0);
  const [token, setToken] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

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
  // Ask in device pixels: it picks a sharper zoom than the dp size would.
  const tiles = useMemo(
    () => (box && token ? satelliteTiles(box, width, height) : []),
    [box, token, width, height],
  );
  const overlay = useMemo(
    () => (box && ready ? projectRoute(route, box, width, height) : []),
    [box, ready, route, width, height],
  );

  const onLayout = (e: LayoutChangeEvent) => {
    const w = Math.round(e.nativeEvent.layout.width);
    if (w > 0 && Math.abs(w - width) > 2) setWidth(w);
  };

  const poly = overlay.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const start = overlay[0];
  const end = overlay[overlay.length - 1];
  const headers = token ? { Authorization: `Bearer ${token}` } : undefined;

  return (
    <View
      style={{ height, overflow: 'hidden' }}
      onLayout={onLayout}
      testID="ticket-map"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {/* Sits underneath: covers loading, gaps and failures. */}
      <MapSketch points={route} height={height} />

      {tiles.map((t) => (
        <Image
          key={t.key}
          source={{ uri: `${ROUTING_BASE_URL}/satellite/${t.z}/${t.x}/${t.y}`, headers }}
          style={{ position: 'absolute', left: t.left, top: t.top, width: t.size, height: t.size }}
          onLoad={() => setReady(true)}
          fadeDuration={0}
          testID="ticket-map-tile"
        />
      ))}

      {overlay.length > 1 ? (
        <Svg style={StyleSheet.absoluteFill} pointerEvents="none">
          <Polyline
            points={poly}
            fill="none"
            stroke={colors.bg}
            strokeOpacity={0.65}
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
          <Pin x={start.x} y={start.y} fill={colors.ok} outline={colors.bg} />
          <Pin x={end.x} y={end.y} fill={colors.bad} outline={colors.bg} />
        </Svg>
      ) : null}
    </View>
  );
}
