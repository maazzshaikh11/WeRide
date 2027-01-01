/**
 * MapSketch — an on-device drawing of a route or a recorded track (no map tiles needed).
 * A soft map-style ground (theme-tinted gradient, no grid), a dark casing under the accent
 * line, a start dot and a destination pin: reads as a map thumbnail without pretending to
 * be imagery.
 * `progress` (0..1) draws the part already ridden in `ink` and puts a marker at that point (the replay).
 * `markers` are extra labelled points (hazards, riders), drawn as the demo's diamonds / dots.
 */
import React, { useMemo, useState } from 'react';
import { LayoutChangeEvent, StyleProp, View, ViewStyle } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Line, Path, Rect, Stop } from 'react-native-svg';
import { useTheme } from '../theme/ThemeProvider';
import { LatLng, isUsableCoord } from '../utils/mapFit';

export interface SketchMarker {
  lat: number;
  lng: number;
  kind: 'hazard' | 'rider' | 'stop';
  color?: string;
  label?: string;
}

/** flat [lat,lng,lat,lng,…] → points */
export function pointsFromFlat(flat: number[]): LatLng[] {
  const out: LatLng[] = [];
  for (let i = 0; i + 1 < flat.length; i += 2) out.push({ lat: flat[i], lng: flat[i + 1] });
  return out;
}

const OUTLINE = '#14140F';

export function MapSketch({ points, height = 150, pad = 28, progress, markers, backgroundColor, style, testID }: {
  points: LatLng[]; height?: number; pad?: number; progress?: number; markers?: SketchMarker[]; backgroundColor?: string; style?: StyleProp<ViewStyle>; testID?: string;
}) {
  const { colors } = useTheme();
  const [w, setW] = useState(335);
  const onLayout = (e: LayoutChangeEvent) => {
    const nw = Math.round(e.nativeEvent.layout.width);
    if (nw > 0 && Math.abs(nw - w) > 2) setW(nw);
  };
  const geo = useMemo(() => {
    let count = 0, sumLat = 0;
    for (const p of points) if (isUsableCoord(p.lat, p.lng)) { count++; sumLat += p.lat; }
    for (const p of markers ?? []) if (isUsableCoord(p.lat, p.lng)) { count++; sumLat += p.lat; }
    if (!count) return null;
    const midLat = sumLat / count;
    const kx = Math.cos((midLat * Math.PI) / 180);
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    const extend = (p: LatLng) => {
      if (!isUsableCoord(p.lat, p.lng)) return;
      const x = p.lng * kx, y = -p.lat;
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    };
    points.forEach(extend);
    markers?.forEach(extend);
    const spanX = maxX - minX, spanY = maxY - minY;
    const availW = Math.max(1, w - pad * 2), availH = Math.max(1, height - pad * 2);
    const scale = spanX === 0 && spanY === 0 ? 0 : Math.min(spanX ? availW / spanX : Infinity, spanY ? availH / spanY : Infinity);
    const offX = (w - spanX * scale) / 2, offY = (height - spanY * scale) / 2;
    const proj = (p: LatLng) => ({ x: offX + (p.lng * kx - minX) * scale, y: offY + (-p.lat - minY) * scale });
    return { proj };
  }, [points, markers, w, height, pad]);

  const line = useMemo(() => {
    if (!geo) return { all: '', done: '', xy: [] as { x: number; y: number }[] };
    const xy: { x: number; y: number }[] = [];
    // Keep the replay's index semantics, but collapse repeated screen pixels
    // for the static planning thumbnail before creating a large SVG string.
    if (progress != null) {
      for (const p of points) if (isUsableCoord(p.lat, p.lng)) xy.push(geo.proj(p));
    } else {
      for (const p of points) {
        if (!isUsableCoord(p.lat, p.lng)) continue;
        const next = geo.proj(p), previous = xy[xy.length - 1];
        if (!previous || Math.hypot(next.x - previous.x, next.y - previous.y) >= 1) xy.push(next);
      }
      const last = points[points.length - 1];
      if (last && isUsableCoord(last.lat, last.lng)) {
        const end = geo.proj(last), previous = xy[xy.length - 1];
        if (!previous || end.x !== previous.x || end.y !== previous.y) xy.push(end);
      }
    }
    const d = (arr: { x: number; y: number }[]) => arr.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join('');
    let done = '';
    if (progress != null && xy.length > 1) {
      const n = Math.max(1, Math.round(progress * (xy.length - 1)));
      done = d(xy.slice(0, n + 1));
    }
    return { all: d(xy), done, xy };
  }, [geo, points, progress]);

  const head = progress != null && line.xy.length > 0 ? line.xy[Math.min(line.xy.length - 1, Math.round(progress * (line.xy.length - 1)))] : null;
  const start = line.xy[0];
  const end = line.xy[line.xy.length - 1];

  return (
    <View onLayout={onLayout} style={[{ height, backgroundColor: colors.bg2, overflow: 'hidden' }, style]} testID={testID} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Svg width={w} height={height}>
        {/* Map-style ground: a soft diagonal wash instead of the graph-paper grid. */}
        <Defs>
          <LinearGradient id="mapGround" x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={backgroundColor ?? colors.bg2} />
            <Stop offset="1" stopColor={backgroundColor ?? colors.card2} />
          </LinearGradient>
        </Defs>
        <Rect x={0} y={0} width={w} height={height} fill="url(#mapGround)" />
        {/* A few very faint contours give depth without looking like a grid. */}
        <Circle cx={w * 0.18} cy={height * 1.05} r={w * 0.42} stroke={colors.line} strokeWidth={1} fill="none" opacity={0.5} />
        <Circle cx={w * 0.88} cy={height * -0.15} r={w * 0.34} stroke={colors.line} strokeWidth={1} fill="none" opacity={0.35} />
        {line.all ? <Path d={line.all} stroke={OUTLINE} strokeWidth={9} strokeLinecap="round" strokeLinejoin="round" fill="none" /> : null}
        {line.all ? <Path d={line.all} stroke={colors.pri} strokeWidth={5} strokeLinecap="round" strokeLinejoin="round" fill="none" /> : null}
        {line.done ? <Path d={line.done} stroke={colors.ink} strokeWidth={5} strokeLinecap="round" strokeLinejoin="round" fill="none" /> : null}
        {geo && markers?.map((m, i) => {
          if (!isUsableCoord(m.lat, m.lng)) return null;
          const p = geo.proj(m);
          return m.kind === 'hazard' ? (
            <Rect key={i} x={p.x - 8} y={p.y - 8} width={16} height={16} rx={3} fill="#FFC20E" stroke={OUTLINE} strokeWidth={2.5} transform={`rotate(45 ${p.x} ${p.y})`} />
          ) : (
            <Circle key={i} cx={p.x} cy={p.y} r={m.kind === 'stop' ? 6 : 9} fill={m.color ?? colors.pri} stroke={OUTLINE} strokeWidth={m.kind === 'stop' ? 2.5 : 3} />
          );
        })}
        {start ? <Circle cx={start.x} cy={start.y} r={8} fill={colors.pri} stroke={OUTLINE} strokeWidth={3} /> : null}
        {end && line.xy.length > 1 ? (
          <>
            {/* Destination pin: a teardrop with a white ring — the shape people read as "end". */}
            <Path
              d={`M${end.x} ${end.y + 4} C${end.x - 11} ${end.y - 6} ${end.x - 10} ${end.y - 17} ${end.x} ${end.y - 17} C${end.x + 10} ${end.y - 17} ${end.x + 11} ${end.y - 6} ${end.x} ${end.y + 4} Z`}
              fill="#1DB954"
              stroke={OUTLINE}
              strokeWidth={2.5}
              strokeLinejoin="round"
            />
            <Circle cx={end.x} cy={end.y - 10} r={3.4} fill="#FFFFFF" />
          </>
        ) : null}
        {head ? <Circle cx={head.x} cy={head.y} r={10} fill={colors.pri} stroke={OUTLINE} strokeWidth={3.5} /> : null}
      </Svg>
    </View>
  );
}
