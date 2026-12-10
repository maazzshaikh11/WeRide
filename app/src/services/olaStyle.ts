/**
 * Ola Maps (Krutrim) vector style loader.
 *
 * The style JSON at api.olamaps.io requires `api_key` on EVERY request, but
 * the URLs *inside* the style (sources, glyphs) don't carry it — and MapLibre
 * RN has no transformRequest hook (maplibre-react-native#415). So: fetch the
 * style JSON ourselves, inject `api_key=` into every http(s) URL within it,
 * and hand the object to `<MapView mapStyle={...}>`.
 *
 * Results are cached per (styleName, apiKey) for the process lifetime.
 */

import { mark } from '@tracking/debugTrace';
import { getLocalMMKV } from './secureStorage';

const OLA_BASE = 'https://api.olamaps.io/tiles/vector/v1/styles';
/** Recursively append the api_key to every URL string in the style JSON. */
export function injectApiKeyIntoStyle(node: unknown, apiKey: string): unknown {
  if (typeof node === 'string') {
    return /^https?:\/\//.test(node) && !node.includes('api_key=')
      ? node + (node.includes('?') ? '&' : '?') + 'api_key=' + apiKey
      : node;
  }
  if (Array.isArray(node)) {
    return node.map(child => injectApiKeyIntoStyle(child, apiKey));
  }
  if (node && typeof node === 'object') {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(node)) {
      out[k] = injectApiKeyIntoStyle(v, apiKey);
    }
    return out;
  }
  return node;
}

const cache = new Map<string, Record<string, unknown>>();
const STYLE_CACHE = 'ola_map_styles_v1';

function readSavedStyle(key: string): Record<string, unknown> | null {
  try {
    const raw = getLocalMMKV(STYLE_CACHE).getString(key);
    if (!raw) return null;
    const style: unknown = JSON.parse(raw);
    return style && typeof style === 'object' && !Array.isArray(style) && (style as Record<string, unknown>).version === 8
      ? style as Record<string, unknown> : null;
  } catch { return null; }
}

/** Append the api_key to a URL unless it is already present. */
function keyifyUrl(url: string, apiKey: string): string {
  return url.includes('api_key=')
    ? url
    : url + (url.includes('?') ? '&' : '?') + 'api_key=' + apiKey;
}

/**
 * MapLibre-react-native's style mapper cannot build vector sources declared
 * with `url` (it constructs a GeoJsonSource with null data and crashes,
 * `GeoJsonSource.<init> parameter url`). Rewrite such sources by fetching the
 * TileJSON and inlining the tile templates instead — the spec-safe
 * representation. Every emitted URL carries the api_key (Ola's tile templates
 * do not include it, and without it the tile requests answer 401).
 */
async function resolveVectorSources(
  style: Record<string, unknown>,
  apiKey: string,
): Promise<void> {
  const sources = (style.sources ?? {}) as Record<string, Record<string, unknown>>;
  await Promise.all(
    Object.entries(sources).map(async ([name, src]) => {
      if (src.type !== 'vector' || typeof src.url !== 'string' || src.tiles) {
        return;
      }
      const res = await fetch(src.url);
      if (!res.ok) {
        throw new Error(`Ola TileJSON "${name}" → HTTP ${res.status}`);
      }
      const tj = (await res.json()) as {
        tiles?: string[];
        bounds?: number[];
        minzoom?: number;
        maxzoom?: number;
        attribution?: string;
      };
      delete src.url;
      if (tj.tiles?.length) {
        src.tiles = tj.tiles.map((t) => keyifyUrl(t, apiKey));
        // The style spec REQUIRES minzoom/maxzoom on a source that carries `tiles`;
        // without them MapLibre drops the source and the map renders empty.
        src.minzoom = tj.minzoom ?? 0;
        src.maxzoom = tj.maxzoom ?? 14;
        if (tj.bounds) src.bounds = tj.bounds;
        if (tj.attribution) src.attribution = tj.attribution;
      }
    }),
  );
}

/**
 * Load the authed Ola vector style. Throws on fetch error or missing key so
 * the caller can surface a clear message instead of a blank map.
 */
export async function loadOlaStyle(
  styleName: string,
  apiKey: string,
): Promise<Record<string, unknown>> {
  if (!apiKey || !apiKey.trim()) {
    throw new Error('OLA_MAPS_CLIENT_KEY is not set — the map style cannot load');
  }
  const cacheKey = `${styleName}:${apiKey}`;
  const hit = cache.get(cacheKey);
  if (hit) return hit;
  // Keep the resolved style across app restarts, so offline reopening does not
  // wait for style.json and TileJSON. Tiles themselves still need a map cache.
  const saved = readSavedStyle(cacheKey);
  if (saved) {
    cache.set(cacheKey, saved);
    return saved;
  }

  const url = `${OLA_BASE}/${styleName}/style.json?api_key=${apiKey}`;
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Ola Maps style "${styleName}" → HTTP ${res.status} (check OLA_MAPS_CLIENT_KEY)`);
  }
  mark('style-inject-start');
  const style = injectApiKeyIntoStyle(await res.json(), apiKey) as Record<string, unknown>;
  mark('style-inject-end');
  mark('style-vectors-start');
  await resolveVectorSources(style, apiKey);
  mark('style-vectors-end');
  cache.set(cacheKey, style);
  try { getLocalMMKV(STYLE_CACHE).set(cacheKey, JSON.stringify(style)); } catch { /* map can still use the in-memory style */ }
  return style;
}
