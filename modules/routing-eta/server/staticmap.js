/**
 * Ola Static Maps — URL builder + validation (the key never leaves the server).
 *
 * Endpoint (verified live with our key):
 *   GET https://api.olamaps.io/tiles/v1/styles/{style}/static/auto/{w}x{h}.png
 *       ?path=lng,lat|lng,lat…&marker=lng,lat|{colour}&api_key=…
 *
 * `path` is pipe-separated lng,lat pairs; markers take a named colour only
 * (hex is rejected by Ola). Both light and dark standard styles work.
 */
export const STATIC_STYLE = { light: 'default-light-standard', dark: 'default-dark-standard' };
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
  const path = String(params.path ?? '').trim();
  const points = path.split('|').filter(Boolean);
  if (points.length < 2 || points.length > MAX_POINTS) {
    return { error: `path must contain 2..${MAX_POINTS} lng,lat points` };
  }
  if (!points.every(isLngLat)) return { error: 'path has a malformed point' };

  const width = Math.round(Number(params.w ?? 400));
  const height = Math.round(Number(params.h ?? 200));
  if (!(width >= 50 && width <= MAX_SIZE && height >= 50 && height <= MAX_SIZE)) {
    return { error: `size must be 50..${MAX_SIZE}` };
  }

  const styleKey = params.style === 'dark' ? 'dark' : 'light';
  const qs = new URLSearchParams();
  qs.set('path', points.join('|'));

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
  return { url: `${base}/tiles/v1/styles/${STATIC_STYLE[styleKey]}/static/auto/${width}x${height}.png?${qs.toString()}` };
}
