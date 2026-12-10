/**
 * Saved places and recent destinations — device-local, never synced.
 *
 * Everything here is a label plus coordinates the rider typed or long-pressed:
 * no PII beyond a place name, so it stays in the non-sensitive local store and is
 * bounded (10 recents) rather than growing forever.
 */
import type { Place } from '../models/domain';

export type SavedKind = 'home' | 'work' | 'favourite';

export interface SavedPlace extends Place {
  id: string;
  kind: SavedKind;
}

const SAVED_KEY = 'saved_places_v1';
const RECENTS_KEY = 'recent_destinations_v1';
const meetupKey = (uid: string) => `meetup_spot_v1:${uid}`;
export const MAX_RECENTS = 10;

function store(): { getString?: (k: string) => string | undefined; set: (k: string, v: string) => void } | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- optional in tests
    const { getLocalMMKV } = require('./secureStorage') as { getLocalMMKV: (id: string) => never };
    return getLocalMMKV('saved_places');
  } catch {
    return null;
  }
}

const cleanPlace = (v: unknown): Place | null => {
  const p = v as { label?: unknown; lat?: unknown; lng?: unknown };
  if (typeof p?.label !== 'string' || !p.label.trim()) return null;
  if (!Number.isFinite(p.lat) || !Number.isFinite(p.lng)) return null;
  return { label: p.label, lat: Number(p.lat), lng: Number(p.lng) };
};

function readJson<T>(key: string, map: (v: unknown) => T | null): T[] {
  try {
    const raw = store()?.getString?.(key);
    const arr = raw ? (JSON.parse(raw) as unknown[]) : [];
    return Array.isArray(arr) ? arr.map(map).filter((x): x is T => x != null) : [];
  } catch {
    return [];
  }
}

export function getSavedPlaces(): SavedPlace[] {
  return readJson<SavedPlace>(SAVED_KEY, (v) => {
    const p = cleanPlace(v);
    const s = v as { id?: unknown; kind?: unknown };
    if (!p || typeof s?.id !== 'string') return null;
    const kind = s.kind === 'home' || s.kind === 'work' || s.kind === 'favourite' ? s.kind : 'favourite';
    return { ...p, id: s.id, kind };
  });
}

export function getMeetupSpot(uid: string): Place | null {
  return readJson(meetupKey(uid), cleanPlace)[0] ?? null;
}

export function saveMeetupSpot(uid: string, place: Place): boolean {
  const storage = store();
  const clean = cleanPlace(place);
  if (!storage || !clean) return false;
  try {
    storage.set(meetupKey(uid), JSON.stringify([clean]));
    return true;
  } catch {
    return false;
  }
}

function writeSaved(list: SavedPlace[]): void {
  try {
    store()?.set(SAVED_KEY, JSON.stringify(list));
  } catch {
    // best effort
  }
}

/** Home / Work are singletons; setting them replaces the previous one. */
export function setHomeOrWork(kind: 'home' | 'work', place: Place): SavedPlace[] {
  const rest = getSavedPlaces().filter((s) => s.kind !== kind);
  const next = [...rest, { ...place, id: kind, kind }];
  writeSaved(next);
  return next;
}

export function addFavourite(place: Place): SavedPlace[] {
  const list = getSavedPlaces();
  const exists = list.some(
    (s) => s.kind === 'favourite' && s.label === place.label && s.lat === place.lat && s.lng === place.lng,
  );
  if (exists) return list;
  const next = [...list, { ...place, id: `fav-${Date.now()}`, kind: 'favourite' as const }];
  writeSaved(next);
  return next;
}

export function removeSaved(id: string): SavedPlace[] {
  const next = getSavedPlaces().filter((s) => s.id !== id);
  writeSaved(next);
  return next;
}

export function getRecents(): Place[] {
  return readJson<Place>(RECENTS_KEY, cleanPlace);
}

/** Most recent first, de-duplicated by label, capped. */
export function addRecent(place: Place): Place[] {
  const clean = cleanPlace(place);
  if (!clean) return getRecents();
  const next = [clean, ...getRecents().filter((r) => r.label !== clean.label)].slice(0, MAX_RECENTS);
  try {
    store()?.set(RECENTS_KEY, JSON.stringify(next));
  } catch {
    // best effort
  }
  return next;
}

export function clearRecents(): void {
  try {
    store()?.set(RECENTS_KEY, '[]');
  } catch {
    // best effort
  }
}
