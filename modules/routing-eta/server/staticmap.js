/**
 * Ola Static Maps — URL builder + validation (the key never leaves the server).
 *
 * Endpoint shape (recovered from the official Ola Flutter client and verified live):
 *   GET /tiles/v1/styles/{style}/static/auto/{w}x{h}.png?path=lng,lat|…&marker=lng,lat|colour&api_key=…
 *   GET /tiles/v1/styles/{style}/static/{minLng},{minLat},{maxLng},{maxLat}/{w}x{h}.png?api_key=…
 *
 * `path` is pipe-separated lng,lat; markers take a named colour only (hex is rejected).
 * Bounds mode draws no route of its own: the app overlays the route itself so it is
 * unmistakably ours and stays crisp at any screen density.
 */
// "lite" styles carry road geometry without the POI/label noise: the route overlay owns the card.
export const STATIC_STYLE = { light: 'default-light-lite', dark: 'default-dark-lite' };
export const MAX_POINTS = 200;
export const MAX_SIZE = 800;
export const MARKER_COLOURS = new Set(['red', 'green', 'blue', 'black', 'white', 'orange', 'purple', 'yellow']);

const isLngLat = (s) => {
  const m = /^(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/.exec(s.trim());
  if (!m) return false;
  const lng = Number(m[1]);
  const lat = Number(m[2]);
  return Number.isFinite(lng) && Number.isFinite(lat) && Math.abs(lat) <= 85 && Math.abs(lng) <= 180;
};

/**
 * Validate the client's request and build the upstream URL.
 * @returns {{url: string} | {error: string}}
 */
export function buildStaticMapUrl(params, apiKey, baseUrl = 'https://api.olamaps.io') {
  const width = Math.round(Number(params.w ?? 400));
  const height = Math.round(Number(params.h ?? 200));
  if (!(width >= 50 && width <= MAX_SIZE && height >= 50 && height <= MAX_SIZE)) {
    return { error: `size must be 50..${MAX_SIZE}` };
  }

  const styleKey = params.style === 'dark' ? 'dark' : 'light';
  const qs = new URLSearchParams();
  let shape;

  if (params.bbox != null) {
    const box = String(params.bbox).split(',');
    if (box.length !== 4) return { error: 'bbox must be minLng,minLat,maxLng,maxLat' };
    if (!box.every((n) => Number.isFinite(Number(n)))) return { error: 'bbox has a malformed number' };
    const [minLng, minLat, maxLng, maxLat] = box.map(Number);
    if (!(minLng < maxLng && minLat < maxLat)) return { error: 'bbox is not a valid box' };
    if (Math.abs(minLat) > 85 || Math.abs(maxLat) > 85 || Math.abs(minLng) > 180 || Math.abs(maxLng) > 180) {
      return { error: 'bbox is out of range' };
    }
    shape = `static/${box.join(',')}`;
  } else {
    const path = String(params.path ?? '').trim();
    const points = path.split('|').filter(Boolean);
    if (points.length < 2 || points.length > MAX_POINTS) {
      return { error: `path must contain 2..${MAX_POINTS} lng,lat points` };
    }
    if (!points.every(isLngLat)) return { error: 'path has a malformed point' };
    qs.set('path', points.join('|'));
    shape = 'static/auto';
  }

  // marker may repeat: marker=lng,lat|red
  const markers = [].concat(params.marker ?? []);
  for (const raw of markers.slice(0, 10)) {
    const [point, colour] = String(raw).split('|');
    if (!isLngLat(point)) return { error: 'marker has a malformed point' };
    if (colour != null && !MARKER_COLOURS.has(colour)) return { error: 'marker colour is not allowed' };
    qs.append('marker', colour ? `${point}|${colour}` : point);
  }

  qs.set('api_key', apiKey);
  const base = String(baseUrl).replace(/\/+$/, '');
  return { url: `${base}/tiles/v1/styles/${STATIC_STYLE[styleKey]}/${shape}/${width}x${height}.png?${qs.toString()}` };
}

/** Satellite raster tile (Ola's only working satellite source; native up to z14). */
export const SATELLITE_MAX_Z = 14;

/** @returns the upstream tile URL, or null when z/x/y are out of range. */
export function buildTileUrl(z, x, y, apiKey, baseUrl = 'https://api.olamaps.io') {
  if (!Number.isInteger(z) || z < 0 || z > SATELLITE_MAX_Z) return null;
  const max = 2 ** z;
  if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= max || y >= max) return null;
  const query =
    'buffer=1&padding=2&url=%2Ftmp%2Fmosaic.json&pixel_selection=first&bidx=1&bidx=2&bidx=3&rescale=20,115';
  const base = String(baseUrl).replace(/\/+$/, '');
  return `${base}/tiles/raster/v1/mosaicjson/tiles/WebMercatorQuad/${z}/${x}/${y}@1x.png?${query}&api_key=${encodeURIComponent(apiKey)}`;
}
