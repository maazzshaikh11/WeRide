/**
 * Place search + POI lookup.
 *
 * General place search uses the Ola geocoder, then Photon and Nominatim.
 * Route category search uses Google Places when configured, with Overpass as
 * an independent fallback. Every result is checked against the selected route.
 *
 * There is no Mapbox data API here: the app's Mapbox token only renders the map
 * (see MapScreen). Roads come from Ola through the routing server, place names
 * from Google, and the keyless OSM sources are the safety net when Google is
 * unreachable or over quota.
 *
 * POI categories ("fuel station" / "cafe") that are asked for **along a route**
 * go to Overpass (OSM), the correct tool for "what is around here": it returns
 * the real stations/cafes near the polyline instead of a name-ranked text match.
 *
 * When the caller passes a route path, every source is searched along it and the
 * results are cut to a corridor around the polyline, ordered from the start —
 * "add a stop" only offers places that are actually between the two ends.
 */
import { ROUTING_BASE_URL } from '../services/endpoints';
import { GOOGLE_MAPS_API_KEY } from '@env';
import { authedFetch } from '../services/idToken';
import { distanceAlongPathKm, distanceToPathM, distanceToSegmentM, isWithinPathEndpoints } from './routeGeo';

export interface GeoResult {
  label: string;
  lat: number;
  lng: number;
}

export interface GeocodeOptions {
  /** Bias results towards this point, e.g. the rider's position or a route midpoint. */
  proximity?: { lat: number; lng: number };
  /**
   * Route polyline. When present, only places within ROUTE_CORRIDOR_M of it are
   * returned, ordered by how far along the route they sit from the start.
   */
  path?: { lat: number; lng: number }[];
}

const OSM_HEADERS = { Accept: 'application/json', 'User-Agent': 'WeRide/1.0 (https://weride.app)' };
const REQUEST_TIMEOUT_MS = 12_000;
const OVERPASS_TIMEOUT_MS = 20_000;
/** "On the way" = within this distance of the route polyline. */
const ROUTE_CORRIDOR_M = 5000;

async function getJson(url: string, timeoutMs: number = REQUEST_TIMEOUT_MS): Promise<any | null> {
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const res = await fetch(url, { headers: OSM_HEADERS, signal: controller?.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    if (timer) clearTimeout(timer);
  }
}

// ---------------------------------------------------------------- Google

/**
 * Google Places route search. The key must be restricted to this Android app.
 * Riders compare place names against the Google Maps app, so this is the
 * primary forward source when configured; Mapbox/OSM stay as fallback.
 *
 * The key is restricted to this Android app (package + signing-cert SHA-1),
 * so every request must identify the caller. A future iOS build needs its own
 * key/restrictions.
 */
const GOOGLE_SEARCH_URL = 'https://places.googleapis.com/v1/places:searchText';
const GOOGLE_GEOCODE_URL = 'https://maps.googleapis.com/maps/api/geocode/json';
const GOOGLE_FIELD_MASK = 'places.displayName,places.formattedAddress,places.location,nextPageToken';
const ANDROID_PACKAGE = 'com.weride';
/** SHA-1 of the debug / release signing certificates, uppercase, no colons. */
const ANDROID_CERT = {
  debug: '885808A47B628D18FD8E7C8979AEC081F63E79D6',
  release: '0671C0DD073F9994428C99855824B9A439FCCBA5',
};

/**
 * The restricted client key is supplied by the local build configuration;
 * tests can replace it with setGoogleMapsKey().
 */
let googleKey: string | null = GOOGLE_MAPS_API_KEY?.trim() || null;

export function setGoogleMapsKey(key: string | null): void {
  googleKey = key && key.trim() ? key.trim() : null;
}

async function googleFetch(url: string, init: RequestInit = {}): Promise<any> {
  const headers: Record<string, string> = {
    'X-Android-Package': ANDROID_PACKAGE,
    'X-Android-Cert': __DEV__ ? ANDROID_CERT.debug : ANDROID_CERT.release,
    ...(init.headers as Record<string, string> | undefined),
  };
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS) : null;
  try {
    const res = await fetch(url, { ...init, headers, signal: controller?.signal });
    if (!res.ok) {
      // Google explains key/restriction problems in the error body — keep it,
      // so a mis-restricted key is diagnosable from a device's logs.
      const detail = await res.json().catch(() => null);
      const why = detail?.error?.message ?? detail?.error_message ?? null;
      throw new Error(`HTTP ${res.status}${why ? `: ${why}` : ''}`);
    }
    return await res.json();
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Google repeats the place name at the start of formattedAddress ("Phoenix
 * Marketcity, Clover Park, Viman Nagar…"), so only prepend the name when the
 * address does not already lead with it.
 */
function googleLabel(name: string, address: string): string {
  if (!name) return address;
  if (address.toLowerCase().startsWith(name.toLowerCase())) return address;
  return [name, address].filter(Boolean).join(', ');
}

function parseGoogle(json: any): GeoResult[] {
  return (json?.places ?? [])
    .map((p: any) => {
      const name = typeof p?.displayName?.text === 'string' ? p.displayName.text.trim() : '';
      const address = typeof p?.formattedAddress === 'string' ? p.formattedAddress.trim() : '';
      return {
        label: googleLabel(name, address),
        lat: p?.location?.latitude,
        lng: p?.location?.longitude,
      };
    })
    .filter((r: GeoResult) => r.label.length > 0 && Number.isFinite(r.lat) && Number.isFinite(r.lng));
}

async function googleForward(q: string, limit: number, proximity?: { lat: number; lng: number }): Promise<GeoResult[]> {
  const body: Record<string, unknown> = { textQuery: q, maxResultCount: limit };
  if (proximity && Number.isFinite(proximity.lat) && Number.isFinite(proximity.lng)) {
    body.locationBias = { circle: { center: { latitude: proximity.lat, longitude: proximity.lng }, radius: 50000 } };
  }
  const json = await googleFetch(GOOGLE_SEARCH_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': googleKey ?? '',
      'X-Goog-FieldMask': GOOGLE_FIELD_MASK,
    },
    body: JSON.stringify(body),
  });
  return parseGoogle(json);
}

/** Search Google's route corridor; still filter returned places against the route locally. */
async function googleAlongPath(q: string, limit: number, path: { lat: number; lng: number }[]): Promise<GeoResult[]> {
  const body: Record<string, unknown> = {
    textQuery: q,
    maxResultCount: Math.min(20, Math.max(1, limit)),
    searchAlongRouteParameters: { polyline: { encodedPolyline: encodePolyline(path) } },
  };
  const results: GeoResult[] = [];
  for (let page = 0; page < 3 && results.length < limit; page++) {
    const json = await googleFetch(GOOGLE_SEARCH_URL, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': googleKey ?? '', 'X-Goog-FieldMask': GOOGLE_FIELD_MASK },
      body: JSON.stringify(body),
    });
    results.push(...parseGoogle(json));
    if (!json?.nextPageToken) break;
    body.pageToken = json.nextPageToken;
  }
  return dedupe(results);
}

/** Standard precision-5 encoded polyline accepted by Google Places. */
function encodePolyline(path: { lat: number; lng: number }[]): string {
  let prevLat = 0, prevLng = 0, encoded = '';
  const encode = (delta: number): string => {
    let value = delta < 0 ? ~(delta << 1) : delta << 1;
    let out = '';
    while (value >= 0x20) { out += String.fromCharCode((0x20 | (value & 0x1f)) + 63); value >>= 5; }
    return out + String.fromCharCode(value + 63);
  };
  for (const p of path) {
    const lat = Math.round(p.lat * 1e5), lng = Math.round(p.lng * 1e5);
    encoded += encode(lat - prevLat) + encode(lng - prevLng);
    prevLat = lat; prevLng = lng;
  }
  return encoded;
}

/** Most specific useful label ("Bandra West"), mirroring the Mapbox reverse. */
const SHORT_NAME_TYPES = ['neighborhood', 'sublocality_level_2', 'sublocality', 'sublocality_level_1', 'locality'];

async function googleReverse(lat: number, lng: number): Promise<string | null> {
  const json = await googleFetch(
    `${GOOGLE_GEOCODE_URL}?latlng=${lat},${lng}&key=${encodeURIComponent(googleKey ?? '')}`,
  );
  for (const r of json?.results ?? []) {
    for (const t of SHORT_NAME_TYPES) {
      const c = (r?.address_components ?? []).find((a: any) => (a?.types ?? []).includes(t));
      if (typeof c?.long_name === 'string' && c.long_name.trim()) return c.long_name.trim();
    }
  }
  return null;
}

// ---------------------------------------------------------------- Photon (OSM)

function photonUrl(q: string, limit: number, proximity?: { lat: number; lng: number }): string {
  const bias =
    proximity && Number.isFinite(proximity.lat) && Number.isFinite(proximity.lng)
      ? `&lat=${proximity.lat}&lon=${proximity.lng}`
      : '';
  return `https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=${limit}${bias}`;
}

function photonLabel(p: any, fallback: string): string {
  const parts = [p?.name, p?.city ?? p?.county ?? p?.state, p?.country].filter(
    (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0,
  );
  return parts.length ? parts.join(', ') : fallback;
}

function parsePhoton(json: any, q: string): GeoResult[] {
  return (json?.features ?? []).map((f: any) => ({
    label: photonLabel(f?.properties, q),
    lat: f?.geometry?.coordinates?.[1] ?? 0,
    lng: f?.geometry?.coordinates?.[0] ?? 0,
  }));
}

// ---------------------------------------------------------------- Nominatim (OSM)

function nominatimUrl(q: string, limit: number, proximity?: { lat: number; lng: number }): string {
  // A generous viewbox (0.75° ≈ 80 km) biases towards what is nearby without excluding a good far match.
  const viewbox =
    proximity && Number.isFinite(proximity.lat) && Number.isFinite(proximity.lng)
      ? `&viewbox=${proximity.lng - 0.75},${proximity.lat + 0.75},${proximity.lng + 0.75},${proximity.lat - 0.75}&bounded=0`
      : '';
  return `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(q)}&format=jsonv2&limit=${limit}&addressdetails=1${viewbox}`;
}

function parseNominatim(json: any, q: string): GeoResult[] {
  if (!Array.isArray(json)) return [];
  return json.map((f: any) => ({
    label: typeof f?.display_name === 'string' && f.display_name.trim() ? f.display_name : q,
    lat: Number(f?.lat),
    lng: Number(f?.lon),
  })).filter((r) => Number.isFinite(r.lat) && Number.isFinite(r.lng));
}

// ---------------------------------------------------------------- Overpass (POIs)

function poiAmenity(q: string): 'fuel' | 'cafe' | null {
  const s = q.toLowerCase();
  if (/\bfuel\b|petrol|gas station|petrol pump|petrol station|diesel/.test(s)) return 'fuel';
  if (/\bcafe\b|coffee|chai|tea stall/.test(s)) return 'cafe';
  return null;
}

function overpassQuery(amenity: string, points: { lat: number; lng: number }[]): string {
  const coords = points.map((p) => `${p.lat.toFixed(5)},${p.lng.toFixed(5)}`).join(',');
  const around = `(around:${ROUTE_CORRIDOR_M},${coords})`;
  const selects = amenity === 'cafe'
    ? `(nwr["amenity"="cafe"]${around};nwr["shop"="tea"]${around};nwr["amenity"="fast_food"]["name"~"chai|tea",i]${around};);`
    : `nwr["amenity"="fuel"]${around};`;
  return `[out:json][timeout:18];${selects}out center;`;
}

function parseOverpass(json: any, amenity: string, fallback: string): GeoResult[] {
  return (json?.elements ?? [])
    .map((e: any) => {
      const name = e.tags?.name ?? e.tags?.brand ?? e.tags?.operator;
      return {
        label: typeof name === 'string' && name.trim() ? name : fallback,
        lat: Number(e.lat ?? e.center?.lat),
        lng: Number(e.lon ?? e.center?.lon),
      };
    })
    .filter((r: GeoResult) => Number.isFinite(r.lat) && Number.isFinite(r.lng));
}

async function overpassAlongPath(q: string, path: { lat: number; lng: number }[]): Promise<GeoResult[]> {
  const amenity = poiAmenity(q);
  if (!amenity || path.length < 2) return [];
  const fallback = amenity === 'fuel' ? 'Fuel station' : 'Cafe';
  // Keep the route shape (not an enormous start-to-end bounding box), while
  // bounding the query size and work done on the JS thread.
  let tolerance = 150;
  let simplified = simplifyPath(path, tolerance);
  while (simplified.length > 160 && tolerance < 600) {
    tolerance *= 2;
    simplified = simplifyPath(path, tolerance);
  }
  const chunkSize = Math.max(2, Math.ceil((simplified.length - 1) / 4) + 1);
  const chunks: typeof path[] = [];
  for (let i = 0; i < simplified.length - 1; i += chunkSize - 1) chunks.push(simplified.slice(i, i + chunkSize));
  const waves = await Promise.allSettled(chunks.map(async (chunk) => {
    const query = overpassQuery(amenity, chunk);
    for (const base of ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter']) {
      try {
        const body = await getJson(`${base}?data=${encodeURIComponent(query)}`, OVERPASS_TIMEOUT_MS);
        if (!Array.isArray(body?.elements) || body?.remark) throw new Error('Incomplete route stop response');
        return parseOverpass(body, amenity, fallback);
      } catch { /* try the mirror */ }
    }
    throw new Error('Route stop search unavailable');
  }));
  if (waves.some((w) => w.status === 'rejected')) throw new Error('Route stop search unavailable');
  return dedupe(waves.flatMap((w) => w.status === 'fulfilled' ? w.value : []));
}

/** Iterative Douglas–Peucker simplification preserves bends without recursion. */
function simplifyPath(path: { lat: number; lng: number }[], tolerance: number): typeof path {
  if (path.length <= 2) return path;
  const keep = new Set([0, path.length - 1]);
  const stack: [number, number][] = [[0, path.length - 1]];
  while (stack.length) {
    const [first, last] = stack.pop()!;
    let max = tolerance, index = -1;
    for (let i = first + 1; i < last; i++) {
      const d = distanceToSegmentM(path[i], path[first], path[last]);
      if (d > max) { max = d; index = i; }
    }
    if (index >= 0) { keep.add(index); stack.push([first, index], [index, last]); }
  }
  return [...keep].sort((a, b) => a - b).map((i) => path[i]);
}

// ---------------------------------------------------------------- merge

const ROUND = 4; // ~11 m grid for de-duplication
function dedupe(results: GeoResult[]): GeoResult[] {
  const seen = new Set<string>();
  const out: GeoResult[] = [];
  for (const r of results) {
    if (!Number.isFinite(r.lat) || !Number.isFinite(r.lng)) continue;
    const key = `${r.lat.toFixed(ROUND)},${r.lng.toFixed(ROUND)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(r);
  }
  return out;
}

/** Places actually on the way, listed in the order the rider reaches them. */
function alongRoute(results: GeoResult[], path: { lat: number; lng: number }[]): GeoResult[] {
  return results
    .filter((r) => distanceToPathM(r, path) <= ROUTE_CORRIDOR_M && isWithinPathEndpoints(r, path))
    .map((place) => ({ place, along: distanceAlongPathKm(path, place) ?? 0 }))
    .sort((a, b) => a.along - b.along)
    .map(({ place }) => place);
}

/**
 * Like geocodeSearch but throws on network / HTTP errors, so callers can tell
 * "no places found" (resolves []) from "search unavailable" (rejects).
 */
/**
 * F3: forward search through OUR server, which calls the Ola geocoder with the
 * server-side key. This is the source the map's results come from now; the Google
 * and keyless OSM paths below stay in the repo but are not called for map results.
 * Returns null when the server is unreachable or the geocoder is unavailable, so
 * the caller can fall back.
 */
export async function olaServerSearch(
  query: string,
  limit = 5,
  near?: { lat: number; lng: number } | null,
): Promise<GeoResult[] | null> {
  const q = query.trim();
  if (q.length < 3) return null;
  // Built by hand: Hermes' URLSearchParams is partial in this RN version, and a
  // throw here was swallowed by the catch below — the request never left the
  // device and search silently fell back to the free OSM sources.
  let qs = `q=${encodeURIComponent(q)}`;
  if (near) qs += `&lat=${encodeURIComponent(String(near.lat))}&lng=${encodeURIComponent(String(near.lng))}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4000);
  try {
    const res = await authedFetch(`${ROUTING_BASE_URL}/geo/search?${qs}`, {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const body = (await res.json()) as { results?: Array<{ label?: string; lat?: number; lng?: number }> };
    const rows = Array.isArray(body?.results) ? body.results : [];
    const out = rows
      .map((r) => ({ label: String(r?.label ?? ''), lat: Number(r?.lat), lng: Number(r?.lng) }))
      .filter((r) => r.label && Number.isFinite(r.lat) && Number.isFinite(r.lng))
      .slice(0, limit);
    return out.length ? out : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function geocodeSearchStrict(query: string, limit = 5, opts?: GeocodeOptions): Promise<GeoResult[]> {
  const q = query.trim();
  if (q.length < 3) return [];

  // A route means "only what is between the start and the destination": every
  // source's results are cut to the corridor and ordered from the start.
  const path = opts?.path && opts.path.length >= 2 ? opts.path : null;
  const onRoute = (results: GeoResult[]) => (path ? alongRoute(results, path) : results);

  // Categories need route-wide POIs, not five destination-biased geocoding hits.
  if (path && poiAmenity(q)) {
    if (googleKey) {
      try {
        const google = onRoute(await googleAlongPath(q, limit, path));
        if (google.length) return google.slice(0, limit);
      } catch { /* Google unavailable: try the independent OSM provider. */ }
    }
    try {
      const matches = onRoute(await overpassAlongPath(q, path));
      // Spread the bounded list over the entire route, not just the first city.
      if (matches.length <= limit) return matches;
      if (limit <= 1) return matches.slice(0, limit);
      return Array.from({ length: limit }, (_, i) => matches[Math.round(i * (matches.length - 1) / (limit - 1))]);
    } catch {
      // Category provider failure is not proof there are no places.
      throw new Error('Route stop search unavailable');
    }
  }

  // F3: Ola through the server first — the provider whose results the map shows.
  try {
    const hits = await olaServerSearch(q, limit, opts?.proximity);
    if (hits) {
      const useful = onRoute(dedupe(hits));
      if (useful.length) return useful.slice(0, limit);
    }
  } catch {
    // fall through to the keyless sources
  }

  // Category along a route (no Google key, or Google had nothing on it): the real
  // POIs around the polyline, best-effort. The bounding box Overpass returns is
  // loose, so the corridor cut above is what makes these results "on the way".

  // Google had nothing: ask OSM (Photon for fuzzy names, Nominatim as a second opinion).
  // One of them failing is fine (the other answers); both failing means the search
  // is UNAVAILABLE, not empty — the strict contract throws so callers can say so.
  const near = opts?.proximity;
  const [photon, nominatim] = await Promise.allSettled([
    getJson(photonUrl(q, limit, near)).then((j) => parsePhoton(j, q)),
    getJson(nominatimUrl(q, limit, near)).then((j) => parseNominatim(j, q)),
  ]);
  if (photon.status === 'rejected' && nominatim.status === 'rejected') throw photon.reason;
  const hits = [
    ...(photon.status === 'fulfilled' ? photon.value : []),
    ...(nominatim.status === 'fulfilled' ? nominatim.value : []),
  ];
  return onRoute(dedupe(hits)).slice(0, limit);
}

export async function geocodeSearch(query: string, limit = 5, opts?: GeocodeOptions): Promise<GeoResult[]> {
  try {
    return await geocodeSearchStrict(query, limit, opts);
  } catch {
    return [];
  }
}

/**
 * Reverse geocode a point to a short place name ("Bandra West"), or null when it cannot be resolved
 * (offline, nothing there). Used to label "my current position" as a real place.
 *
 * Google first (it knows the short neighbourhood name riders recognise), then
 * Nominatim (keyless) — the same two sources the forward search uses.
 */
/** F3: reverse label through our server (Ola), null when it cannot answer. */
async function olaServerReverse(lat: number, lng: number): Promise<string | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4000);
  try {
    const res = await authedFetch(`${ROUTING_BASE_URL}/geo/reverse?lat=${lat}&lng=${lng}`, {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const body = (await res.json()) as { label?: unknown };
    return typeof body?.label === 'string' && body.label.trim() ? body.label.trim() : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function reverseGeocode(lat: number, lng: number): Promise<string | null> {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  // F3: the map's labels come from the server's Ola geocoder, then OSM. Google is
  // kept in this file for reference but is not called here.
  try {
    const s = await olaServerReverse(lat, lng);
    if (s) return s;
  } catch {
    // fall through
  }
  try {
    const json = await getJson(
      `https://nominatim.openstreetmap.org/reverse?lat=${lat}&lon=${lng}&format=jsonv2&zoom=14&addressdetails=1`,
    );
    const name = json?.name || json?.display_name;
    if (typeof name !== 'string' || !name.trim()) return null;
    // Nominatim repeats the full address; the leading part is the place name.
    const short = name.split(',')[0].trim();
    return short || null;
  } catch {
    return null;
  }
}


/**
 * Google forward/reverse helpers remain available for reference; route category
 * search uses the same adapter and an encoded route polyline.
 */
export const googleProviderForReference = {
  forward: googleForward,
  reverse: googleReverse,
  alongPath: googleAlongPath,
  configured: () => Boolean(googleKey),
};
