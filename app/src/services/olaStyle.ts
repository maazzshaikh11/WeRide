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

/**
 * Load the authed Ola vector style. Throws on fetch error or missing key so
 * the caller can surface a clear message instead of a blank map.
 */
export async function loadOlaStyle(
  styleName: string,
  apiKey: string,
): Promise<Record<string, unknown>> {
  const cacheKey = `${styleName}:${apiKey}`;
  const hit = cache.get(cacheKey);
  if (hit) return hit;

  const url = `${OLA_BASE}/${styleName}/style.json?api_key=${apiKey}`;
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Ola Maps style "${styleName}" → HTTP ${res.status} (check OLA_MAPS_API_KEY)`);
  }
  const style = injectApiKeyIntoStyle(await res.json(), apiKey) as Record<string, unknown>;
  cache.set(cacheKey, style);
  return style;
}
