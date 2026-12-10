/**
 * Camera fit planning for the ride map ("the route is the hero").
 *
 * Pure functions only — no Mapbox import — so the edge cases are unit-tested.
 * MapScreen turns a FitPlan into camera.fitBounds() / camera.setCamera().
 *
 * Edge cases handled here:
 *  - same start/end, or a route shorter than MIN_FIT_SPAN_M → a 'point' plan
 *    (centre + street-level zoom) instead of a degenerate zero-area box that
 *    Mapbox would zoom to its max level;
 *  - unusable coordinates (NaN, out of range, and (0,0) "null island", which is
 *    what an uninitialised fix looks like) are dropped — a single stray (0,0)
 *    would otherwise stretch the box across the Atlantic and zoom the map out
 *    to the whole world;
 *  - very long routes need no special case: the box simply gets large and
 *    Mapbox picks a low zoom, same as Google Maps.
 */

export type LngLat = [number, number];

export interface LatLng {
  lat: number;
  lng: number;
}

/** Below this box size (metres, longest side) we centre + zoom instead of fitting. */
export const MIN_FIT_SPAN_M = 150;
/** Street-level zoom used for 'point' plans (same start/end, very short routes). */
export const POINT_FIT_ZOOM = 16;

const M_PER_DEG_LAT = 111_320;

/** True for a coordinate that can be shown on a map and is not (0,0). */
export function isUsableCoord(lat: number, lng: number): boolean {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return false;
  // (0,0) is the Gulf of Guinea: never a real ride, always an uninitialised fix.
  if (lat === 0 && lng === 0) return false;
  return true;
}

/**
 * Centre + zoom that shows every point — the "overview" of a route.
 *
 * We always use centre+zoom (with MapLibre's setCamera) instead of a bounds box
 * (camera.fitBounds): one primitive, one animation path, and no dependence on how
 * the native bounds setter interprets padding.
 */
export function planFitCenter(points: LatLng[], viewport?: {
  width: number; height: number;
}): { center: LngLat; zoom: number } | null {
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;
  let count = 0;

  for (const p of points) {
    if (!isUsableCoord(p.lat, p.lng)) continue;
    count += 1;
    if (p.lat < minLat) minLat = p.lat;
    if (p.lat > maxLat) maxLat = p.lat;
    if (p.lng < minLng) minLng = p.lng;
    if (p.lng > maxLng) maxLng = p.lng;
  }
  if (count === 0) return null;

  const midLat = (minLat + maxLat) / 2;
  const midLng = (minLng + maxLng) / 2;
  const heightM = (maxLat - minLat) * M_PER_DEG_LAT;
  const widthM = (maxLng - minLng) * M_PER_DEG_LAT * Math.cos((midLat * Math.PI) / 180);
  const spanM = Math.max(heightM, widthM);

  if (viewport) {
    // MapLibre's world is 512 points at zoom zero. Reserve room for the outside
    // edges of the rider markers as well as the controls already in the padding.
    const mercatorY = (lat: number) => {
      const radians = Math.max(-85.051129, Math.min(85.051129, lat)) * Math.PI / 180;
      return Math.asinh(Math.tan(radians));
    };
    const minY = mercatorY(minLat);
    const maxY = mercatorY(maxLat);
    const widthFraction = (maxLng - minLng) / 360;
    const heightFraction = (maxY - minY) / (2 * Math.PI);
    const xScale = widthFraction ? Math.max(32, viewport.width - 44) / (512 * widthFraction) : Infinity;
    const yScale = heightFraction ? Math.max(32, viewport.height - 44) / (512 * heightFraction) : Infinity;
    const centerLat = Math.atan(Math.sinh((minY + maxY) / 2)) * 180 / Math.PI;
    return {
      center: [midLng, centerLat],
      zoom: Math.max(0, Math.min(POINT_FIT_ZOOM, Math.log2(Math.min(xScale, yScale)))),
    };
  }

  if (spanM < MIN_FIT_SPAN_M) {
    return { center: [midLng, midLat], zoom: POINT_FIT_ZOOM };
  }
  // ~1 degree of span per zoom level at the equator, with a little breathing room.
  const spanDeg = Math.max(spanM / M_PER_DEG_LAT, 0.0005);
  const zoom = Math.max(2, Math.min(16, Math.log2(360 / spanDeg) - 0.35));
  return { center: [midLng, midLat], zoom };
}

/**
 * Viewport padding [top, right, bottom, left] that keeps the route clear of the
 * floating header (top), FAB column (right) and bottom sheet (bottom).
 */
export function fitPadding(layout: {
  headerHeight: number;
  fabColumnWidth: number;
  sheetHeight: number;
  gutter?: number;
}): [number, number, number, number] {
  const gutter = layout.gutter ?? 32;
  return [
    layout.headerHeight + gutter,
    layout.fabColumnWidth + gutter,
    layout.sheetHeight + gutter,
    gutter,
  ];
}
