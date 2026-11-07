/**
 * Map style mode: Auto (local sunrise/sunset) / Light / Dark / Follow app theme.
 * Device-local preference; survives restarts; default is Follow app theme so an
 * existing rider sees no change until they choose.
 */
import { isDaylight } from '../utils/sunTimes';

export type MapStyleMode = 'auto' | 'light' | 'dark' | 'theme';
export type MapScheme = 'light' | 'dark';

export const MAP_STYLE_MODES: MapStyleMode[] = ['theme', 'auto', 'light', 'dark'];
export const MAP_STYLE_LABELS: Record<MapStyleMode, string> = {
  theme: 'App theme',
  auto: 'Auto',
  light: 'Light',
  dark: 'Dark',
};
const KEY = 'map_style_mode';

function store(): { getString?: (k: string) => string | undefined; set: (k: string, v: boolean | string) => void } | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- optional in tests
    const { getLocalMMKV } = require('../services/secureStorage') as { getLocalMMKV: (id: string) => never };
    return getLocalMMKV('map_flags');
  } catch {
    return null;
  }
}

let cached: MapStyleMode | null = null;
/** Listeners so a mounted map picks the change up immediately (no 60 s wait). */
const listeners = new Set<() => void>();

export function subscribeMapStyleMode(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function getMapStyleMode(): MapStyleMode {
  if (cached) return cached;
  try {
    const raw = store()?.getString?.(KEY);
    cached = (MAP_STYLE_MODES as string[]).includes(raw ?? '') ? (raw as MapStyleMode) : 'theme';
  } catch {
    cached = 'theme';
  }
  return cached;
}

export function setMapStyleMode(mode: MapStyleMode): void {
  cached = mode;
  try {
    store()?.set(KEY, mode);
  } catch {
    // in-memory only
  }
  listeners.forEach((fn) => fn());
}

/**
 * The scheme to draw. `now` and the position only matter in Auto; a missing
 * position falls back to the app theme rather than guessing at night.
 */
export function resolveMapScheme(
  mode: MapStyleMode,
  appScheme: MapScheme,
  now: Date,
  pos: { lat: number; lng: number } | null | undefined,
): MapScheme {
  if (mode === 'light') return 'light';
  if (mode === 'dark') return 'dark';
  if (mode === 'auto') {
    if (!pos) return appScheme;
    return isDaylight(now, pos.lat, pos.lng) ? 'light' : 'dark';
  }
  return appScheme;
}
