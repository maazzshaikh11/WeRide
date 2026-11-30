/**
 * Place search + POI lookup.
 *
 * Forward search is multi-source: Google Places first when a Maps API key is
 * configured (its India place names match the Google Maps app riders expect),
 * then — only when it matched nothing — OpenStreetMap's Photon and Nominatim,
 * which carry far better India POI coverage (colleges, hospitals, shops) and add
 * fuzzy matching. Every source is biased to a proximity point when the caller
 * has one.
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
import { authedFetch } from '../services/idToken';
import { distanceAlongPathKm, distanceToPathM } from './routeGeo';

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
/** A search along a route fans out over this many evenly spaced points on it. */
const ROUTE_ANCHORS = 5;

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
 * Google Places + Geocoding — dormant reference provider (no key ships in the app).
 * Riders compare place names against the Google Maps app, so this is the
 * primary forward source when configured; Mapbox/OSM stay as fallback.
 *
 * The key is restricted to this Android app (package + signing-cert SHA-1),
 * so every request must identify the caller. A future iOS build needs its own
 * key/restrictions.
 */
const GOOGLE_SEARCH_URL = 'https://places.googleapis.com/v1/places:searchText';
const GOOGLE_GEOCODE_URL = 'https://maps.googleapis.com/maps/api/geocode/json';
const GOOGLE_FIELD_MASK = 'places.displayName,places.formattedAddress,places.location';
const ANDROID_PACKAGE = 'com.weride';
/** SHA-1 of the debug / release signing certificates, uppercase, no colons. */
const ANDROID_CERT = {
  debug: '885808A47B628D18FD8E7C8979AEC081F63E79D6',
  release: '0671C0DD073F9994428C99855824B9A439FCCBA5',
};

/**
 * No Google key ships in the app: search/reverse go through the server (Ola) or
 * OSM. The Google provider below is dormant; tests install a key with
 * setGoogleMapsKey() to exercise it.
 */
let googleKey: string | null = null;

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

/**
 * Search along a route: one call per anchor (start → end), merged, so a long ride
 * is covered end to end instead of only around the destination. Google has no
 * "along a route" mode — the corridor cut happens on the results (see alongRoute).
 * shortcut: anchors are the polyline's own points, so a sparse straight-line path gets 2 circles.
 */
async function googleAlongPath(q: string, limit: number, path: { lat: number; lng: number }[]): Promise<GeoResult[]> {
  const waves = await Promise.all(samplePath(path, ROUTE_ANCHORS).map((a) => googleForward(q, limit, a)));
  return dedupe(waves.flat());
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

/** Evenly spaced sample points along the polyline (at least the endpoints). */
function samplePath(path: { lat: number; lng: number }[], max = 6): { lat: number; lng: number }[] {
  if (path.length <= max) return path;
  const out: { lat: number; lng: number }[] = [];
  for (let i = 0; i < max; i++) out.push(path[Math.round((i * (path.length - 1)) / (max - 1))]);
  return out;
}

function overpassQuery(amenity: string, points: { lat: number; lng: number }[], limit: number): string {
  // A single bounding box over the sampled path: one cheap statement.
  // (`around:` per point or `out center` make Overpass time out — verified.)
  const lats = points.map((p) => p.lat);
  const lngs = points.map((p) => p.lng);
  const minLat = Math.min(...lats);
  const maxLat = Math.max(...lats);
  const minLng = Math.min(...lngs);
  const maxLng = Math.max(...lngs);
  return `[out:json][timeout:25];node["amenity"="${amenity}"](${minLat.toFixed(5)},${minLng.toFixed(5)},${maxLat.toFixed(5)},${maxLng.toFixed(5)});out ${limit * 4};`;
}

function parseOverpass(json: any, amenity: string, fallback: string): GeoResult[] {
  return (json?.elements ?? [])
    .map((e: any) => {
      const name = e.tags?.name ?? e.tags?.brand ?? e.tags?.operator;
      return {
        label: typeof name === 'string' && name.trim() ? name : fallback,
        lat: Number(e.lat),
        lng: Number(e.lon),
      };
    })
    .filter((r: GeoResult) => Number.isFinite(r.lat) && Number.isFinite(r.lng));
}

async function overpassAlongPath(q: string, path: { lat: number; lng: number }[], limit: number): Promise<GeoResult[]> {
  const amenity = poiAmenity(q);
  if (!amenity || path.length < 2) return [];
  const fallback = amenity === 'fuel' ? 'Fuel station' : 'Cafe';
  const query = overpassQuery(amenity, samplePath(path), limit);
  // The public Overpass instance is flaky (transient timeouts / 504s) — try a
  // mirror before giving up, with a short pause so a busy instance can catch up.
  for (const base of ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter']) {
    try {
      const json = await getJson(`${base}?data=${encodeURIComponent(query)}`, OVERPASS_TIMEOUT_MS);
      const hits = dedupe(parseOverpass(json, amenity, fallback));
      if (hits.length) return hits.slice(0, limit * 2);
    } catch {
      // try the next mirror
    }
    await new Promise((resolve) => setTimeout(resolve, 1_200));
  }
  return [];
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
    .filter((r) => distanceToPathM(r, path) <= ROUTE_CORRIDOR_M)
    .sort((a, b) => (distanceAlongPathKm(path, a) ?? 0) - (distanceAlongPathKm(path, b) ?? 0));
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
  if (path && poiAmenity(q)) {
    const pois = onRoute(await overpassAlongPath(q, path, limit));
    if (pois.length) return pois.slice(0, limit);
  }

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
 * The Google paths above are kept for reference and for any future opt-in switch.
 * They are deliberately NOT called by the map's search/reverse path (F3). Exporting
 * them here keeps them in the build and documents that they are dormant.
 */
export const googleProviderForReference = {
  forward: googleForward,
  reverse: googleReverse,
  alongPath: googleAlongPath,
  configured: () => Boolean(googleKey),
};
