/**
 * Ola Maps Geocoder adapter (forward + reverse).
 *
 * Endpoints (verified live against api.olamaps.io with a working key):
 *   GET https://api.olamaps.io/places/v1/geocode?address=<q>&api_key=<key>
 *   GET https://api.olamaps.io/places/v1/reverse-geocode?latlng=<lat>,<lng>&api_key=<key>
 * Forward response: { "geocodingResults":[ { formatted_address, name,
 *   geometry:{ location:{ lat, lng } }, place_id, types, layer } ] }
 * Reverse response: { "results":[ { formatted_address, name,
 *   geometry:{ location:{ lat, lng } }, distance_meters } ] }
 *
 * Normalised into { label, lat, lng } (forward) / string|null (reverse), the
 * same shapes the app's geocode.ts uses.
 *
 * NOTE: Ola's `/places/v1/geocode` has no documented proximity bias (that lives
 * on its Autocomplete API), so `opts.proximity` is accepted for interface parity
 * but intentionally ignored rather than silently faked.
 *
 * @typedef {import('./index.js').Geocoder} Geocoder
 */
import { fetchJson } from './http.js';
import { getOlaApiKey, getOlaBaseUrl } from './config.js';

function parseForward(data, fallback, limit) {
  // Live API returns "geocodingResults"; older docs show "results". Accept both.
  const results = Array.isArray(data?.geocodingResults)
    ? data.geocodingResults
    : Array.isArray(data?.results)
      ? data.results
      : [];
  return results
    .map((r) => {
      const loc = r?.geometry?.location ?? {};
      const label =
        (typeof r?.formatted_address === 'string' && r.formatted_address.trim())
          ? r.formatted_address
          : (typeof r?.name === 'string' && r.name.trim() ? r.name : fallback);
      return { label, lat: Number(loc.lat), lng: Number(loc.lng) };
    })
    .filter((r) => Number.isFinite(r.lat) && Number.isFinite(r.lng))
    .slice(0, limit);
}

function parseReverse(data) {
  const first = Array.isArray(data?.results) ? data.results[0] : null;
  const label = first?.formatted_address ?? first?.name;
  return typeof label === 'string' && label.trim() ? label.trim() : null;
}

/** @returns {Geocoder} */
export function createOlaGeocoder() {
  return {
    name: 'ola',
    available: () => Boolean(getOlaApiKey()),

    forward: async (query, opts = {}) => {
      const key = getOlaApiKey();
      const q = String(query || '').trim();
      if (!key || q.length < 3) return [];
      const params = new URLSearchParams({ address: q, api_key: key });
      const data = await fetchJson(`${getOlaBaseUrl()}/places/v1/geocode?${params.toString()}`);
      return parseForward(data, q, opts.limit ?? 5);
    },

    reverse: async (lat, lng) => {
      const key = getOlaApiKey();
      if (!key || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
      const params = new URLSearchParams({ latlng: `${lat},${lng}`, api_key: key });
      const data = await fetchJson(`${getOlaBaseUrl()}/places/v1/reverse-geocode?${params.toString()}`);
      return parseReverse(data);
    },
  };
}
