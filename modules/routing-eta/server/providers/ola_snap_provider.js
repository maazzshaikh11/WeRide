/**
 * Ola Maps SnapToRoad adapter (B2).
 *
 * Endpoint (documented, not exercised live here — the server key is set but the
 * response body could not be verified from this environment):
 *   GET https://api.olamaps.io/routing/v1/snapToRoad
 *   query: points=lat,lng|lat,lng..., enhancePath=false|true, api_key
 *   header: X-Request-Id
 *   https://maps.olakrutrim.com/docs/roads-apis/snap-to-road-api
 *
 * The body is parsed DEFENSIVELY (snappedPoints[].location, snapped_points, or
 * GeoJSON features). An unrecognised body returns null and the caller keeps the
 * free position — nothing is fabricated, and a provider outage never moves the
 * puck.
 */
import { fetchJson } from './http.js';
import { getOlaApiKey, getOlaBaseUrl } from './config.js';

/** The documented limit is one request per 100 points. */
export const SNAP_MAX_POINTS = 100;
/** Retries after a 429 (total attempts = 1 + SNAP_MAX_RETRIES). */
export const SNAP_MAX_RETRIES = 2;

/** @typedef {{lat:number, lng:number}} Point */

/** @param {Point[]} pts */
export function encodePoints(pts) {
  return pts.map((p) => `${p.lat},${p.lng}`).join('|');
}

/**
 * The exact request URL for one batch. Shared by the proxy and the probe script,
 * so a probe exercises the same encoding/parameters the server uses.
 * @param {Point[]} batch
 * @param {{enhancePath?: boolean, apiKey?: string}} [opts]
 */
export function buildSnapUrl(batch, opts = {}) {
  const key = opts.apiKey ?? getOlaApiKey();
  const enhance = opts.enhancePath === true;
  return (
    `${getOlaBaseUrl()}/routing/v1/snapToRoad?points=${encodeURIComponent(encodePoints(batch))}` +
    `&enhancePath=${enhance}&api_key=${encodeURIComponent(key)}`
  );
}

/**
 * Parse the documented response defensively into [{lat,lng}] aligned to the
 * request order (best effort: originalIndex when present, else array order).
 * @param {any} body
 * @param {number} expected
 * @returns {Point[]|null}
 */
export function parseSnapResponse(body, expected) {
  if (!body || typeof body !== 'object') return null;
  /** @type {Array<{lat:number,lng:number,index?:number}>} */
  const out = [];

  const push = (lat, lng, index) => {
    if (Number.isFinite(lat) && Number.isFinite(lng)) {
      out.push({ lat: Number(lat), lng: Number(lng), index: Number.isFinite(index) ? Number(index) : out.length });
    }
  };

  const rows = Array.isArray(body.snappedPoints)
    ? body.snappedPoints
    : Array.isArray(body.snapped_points)
      ? body.snapped_points
      : Array.isArray(body.features)
        ? body.features
        : null;

  if (!rows) return null;
  for (const row of rows) {
    const loc = row?.location ?? row?.geometry?.coordinates;
    if (Array.isArray(loc)) push(loc[1], loc[0], row?.originalIndex);
    else if (loc && typeof loc === 'object') push(loc.lat, loc.lng, row?.originalIndex ?? row?.original_index);
    else push(row?.lat, row?.lng, row?.originalIndex);
  }
  if (out.length === 0) return null;
  // Restore request order when the provider gave indices.
  if (out.some((r) => r.index !== undefined) && out.length === expected) {
    out.sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
  }
  return out.map(({ lat, lng }) => ({ lat, lng }));
}

/**
 * Snap a sequence of points. Returns null when unconfigured, rejected or the
 * body is unrecognised. Batches at SNAP_MAX_POINTS and backs off on 429.
 * @param {Point[]} points
 * @param {{fetchImpl?: typeof fetch, requestId?: string, enhancePath?: boolean}} [opts]
 * @returns {Promise<Point[]|null>}
 */
export async function snapToRoad(points, opts = {}) {
  const key = getOlaApiKey();
  if (!key) return null;
  const clean = (points ?? []).filter((p) => Number.isFinite(p?.lat) && Number.isFinite(p?.lng));
  if (clean.length < 1) return null;
  const requestId = opts.requestId ?? `weride-snap-${Date.now()}`;
  const enhance = opts.enhancePath === true;

  const out = [];
  for (let i = 0; i < clean.length; i += SNAP_MAX_POINTS) {
    const batch = clean.slice(i, i + SNAP_MAX_POINTS);
    const url = buildSnapUrl(batch, { enhancePath: enhance, apiKey: key });
    let body = null;
    for (let attempt = 0; attempt <= SNAP_MAX_RETRIES; attempt += 1) {
      try {
        body = await fetchJson(url, { headers: { 'X-Request-Id': requestId }, fetchImpl: opts.fetchImpl });
        break;
      } catch (err) {
        const status = err && err.status;
        if (status === 429 && attempt < SNAP_MAX_RETRIES) {
          await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
          continue;
        }
        return null; // 400/401/5xx/timeout: keep the free position
      }
    }
    const parsed = parseSnapResponse(body, batch.length);
    if (!parsed) return null;
    out.push(...parsed);
  }
  return out.length ? out : null;
}
