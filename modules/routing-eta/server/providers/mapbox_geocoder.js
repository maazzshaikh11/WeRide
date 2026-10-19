/**
 * Mapbox Geocoder adapter (forward + reverse), mirroring the shapes the app's
 * client-side geocode.ts already returns ({ label, lat, lng }).
 *
 * Token comes from MAPBOX_ACCESS_TOKEN (server-side). When unset, forward()
 * resolves [] and reverse() resolves null — never a fabricated place.
 *
 * @typedef {import('./index.js').Geocoder} Geocoder
 */
import { fetchJson } from './http.js';
import { getMapboxToken } from '../mapbox_directions.js';

const MAPBOX_GEOCODE = 'https://api.mapbox.com/geocoding/v5/mapbox.places';

/** @returns {Geocoder} */
export function createMapboxGeocoder() {
  return {
    name: 'mapbox',
    available: () => Boolean(getMapboxToken()),

    forward: async (query, opts = {}) => {
      const token = getMapboxToken();
      const q = String(query || '').trim();
      if (!token || q.length < 3) return [];
      const limit = opts.limit ?? 5;
      const prox =
        opts.proximity && Number.isFinite(opts.proximity.lat) && Number.isFinite(opts.proximity.lng)
          ? `&proximity=${opts.proximity.lng},${opts.proximity.lat}`
          : '';
      const url =
        `${MAPBOX_GEOCODE}/${encodeURIComponent(q)}.json` +
        `?access_token=${token}&limit=${limit}` +
        `&types=place,locality,neighborhood,address,poi${prox}`;
      const data = await fetchJson(url);
      return (data?.features ?? [])
        .map((f) => ({
          label: f?.place_name ?? f?.text ?? q,
          lat: Number(f?.center?.[1]),
          lng: Number(f?.center?.[0]),
        }))
        .filter((r) => Number.isFinite(r.lat) && Number.isFinite(r.lng))
        .slice(0, limit);
    },

    reverse: async (lat, lng) => {
      const token = getMapboxToken();
      if (!token || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
      const url =
        `${MAPBOX_GEOCODE}/${lng},${lat}.json` +
        `?access_token=${token}&limit=1&types=neighborhood,locality,place`;
      const data = await fetchJson(url);
      const f = (data?.features ?? [])[0];
      const label = f?.text ?? (typeof f?.place_name === 'string' ? f.place_name.split(',')[0] : null);
      return typeof label === 'string' && label.trim() ? label.trim() : null;
    },
  };
}
