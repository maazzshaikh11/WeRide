/**
 * Map behaviour flags (spec R3) — every behaviour change ships behind one of
 * these, default ON, so a regression can be killed without touching logic.
 *
 * A flag turned OFF by the circuit breaker stays off for the process lifetime
 * (and is recorded in docs/map/MAP_REPORT.md).
 */
export const MAP_FLAGS = {
  /** M1: the camera controller owns every camera write (M1.2a migration). */
  'camera.controller': true,
  /** M1: compass button + north reset. */
  'camera.compass': true,
  /** M2: snap/heading/prediction pipeline for the camera and own marker.
   *  ON after C4: S6 100 % not captured (noise-free) / 90 % noisy, S11 100 %
   *  within 2.5 m, S15 0 captures, sweep 2.5x/8 s passes all three. */
  'nav.pipeline': true,
  /** M2.3/M2.5-G7: bounded step + measurement while held.
   *  ON after D1: with holdFix the published step never exceeds the rider's real
   *  displacement (S3/S7, both IMU modes, 0 violations), and spoofs stay 0.
   *  Without it S3 catches up 38-48 m in one tick at the stop. */
  'tracking.holdFix': true,
  /** C1: advance the EKF to publish time when no IMU sample is available.
   *  ON after the windowed gate: ON <= OFF + 0.5 m in warm-up/cruise/stop and
   *  cruise p95 inside speed*0.3+1 (S1 3.5, S3 3.1, S13 2.9 m no-IMU, vs 57-63
   *  with it off). Uses the fresh platform speed and never predicts while held. */
  'tracking.predictPublish': true,
  /** 0: real elapsed dt (M2.6b-1). OFF restores the nominal tick interval. */
  'tracking.realDt': true,
  /** 0: drop >35 m and stale/out-of-order fixes (M2.6b-2). */
  'tracking.cleanInput': true,
  /** 0: speed/dt-scaled Q and Huber weighting (M2.6c). */
  'tracking.vehicleModel': true,
  /** 0: spoof only on physical implausibility (M2.6c). */
  'tracking.spoofGate': true,
  /** 0: heading process noise (2 deg)^2 (D2). OFF restores (1 deg)^2. */
  'tracking.headingQ4': true,
  /** M3: screen-fixed own marker while following. */
  'own.overlayMarker': false,
  /** B3: off-screen crew chips on the map edge (tap to focus a rider). */
  'crew.chips': true,
  /** B3.2: the collapsible rider strip (leader-first, SOS pinned). */
  'crew.strip': true,
  /** M4/A4: motion-track driven crew layer (≤30 Hz, separate heading arrow). */
  'crew.motion': true,
  /** M5/A7: speed-adaptive zoom and maneuver boost (controller-owned writes). */
  'nav.zoom': true,
  /** Voice guidance is BUILT and ON. The Kotlin engine degrades to silence when the
   *  platform TTS is missing or unready — it never blocks a ride. The audible check
   *  (ducking, wording, mute) is a device verification, not a feature gap. */
  'nav.voice': true,
  /** B4: alternate route lines (grey, below the main line) + local preview.
   *  Tap highlights an alternative; the route store, group route and reroute are
   *  never touched. */
  'nav.alternates': true,
  /** M7: dead-reckoning and "GPS weak". */
  'nav.gpsWeak': true,
  /** M8: Ola autocomplete behind the existing geocode path. */
  'search.provider': false,
  /** M8: saved places and recents. */
  'search.savedPlaces': false,
  /** B2: server-proxied Ola SnapToRoad for off-route riding. ON: the live body is
   *  recorded and parsed (docs/map/snap-probe.json), client caps at 1 call/10 s and
   *  300 per ride, server quota 400/hour per uid. */
  'nav.freeSnap': true,
  /** M7.5: auto day/night style switch (default off per spec). */
  'style.autoDayNight': false,
  /** Section 7: in-app dev ride simulator (QA builds only). */
  'sim.enabled': false,
} as const;

export type MapFlag = keyof typeof MAP_FLAGS;

/**
 * Flags introduced AFTER M1 (spec s1). Safe Mode switches all of them off and
 * leaves the M1 camera behaviour (camera.controller / camera.compass) alone.
 */
const POST_M1_FLAGS = new Set<MapFlag>([
  'nav.pipeline',
  'tracking.holdFix',
  'tracking.realDt',
  'tracking.cleanInput',
  'tracking.vehicleModel',
  'tracking.spoofGate',
  'tracking.headingQ4',
  'own.overlayMarker',
  'crew.chips',
  'crew.strip',
  'crew.motion',
  'nav.zoom',
  'nav.voice',
  'nav.alternates',
  'nav.gpsWeak',
  'nav.freeSnap',
  'search.provider',
  'search.savedPlaces',
  'sim.enabled',
  'style.autoDayNight',
]);

const SAFE_MODE_KEY = 'map_safe_mode';
/** E2: QA-only per-flag overrides, persisted next to Safe Mode. */
const OVERRIDES_KEY = 'map_flag_overrides';
let overrides: Record<string, boolean> | null = null;
let safeMode: boolean | null = null;

function store(): {
  getBoolean?: (k: string) => boolean | undefined;
  getString?: (k: string) => string | undefined;
  set: (k: string, v: boolean | string) => void;
} | null {
  try {
    // The instance opener lives in secureStorage so every MMKV in the app is
    // created (and reviewed) in one place; flags contain no PII.
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- optional in tests
    const { getLocalMMKV } = require('../services/secureStorage') as { getLocalMMKV: (id: string) => never };
    return getLocalMMKV('map_flags');
  } catch {
    return null;
  }
}

/** s1: persisted, hidden. ON = every post-M1 feature off for this device. */
export function setSafeMode(on: boolean): void {
  safeMode = on;
  try {
    store()?.set(SAFE_MODE_KEY, on);
  } catch {
    // persistence is best-effort; the in-memory value still applies
  }
}

export function isSafeMode(): boolean {
  if (safeMode == null) {
    try {
      safeMode = Boolean(store()?.getBoolean?.(SAFE_MODE_KEY));
    } catch {
      safeMode = false;
    }
  }
  return safeMode;
}

/** s3 breaker: this many exceptions inside this window disable the flag. */
const BREAKER_TRIPS = 3;
const BREAKER_WINDOW_MS = 60_000;

const failures = new Map<MapFlag, number[]>();
/** s2/s3: one line per tripped breaker, read by the diagnostics screen. */
export const breakerLog: string[] = [];
const disabled = new Map<MapFlag, string>();

function loadOverrides(): Record<string, boolean> {
  if (overrides) return overrides;
  try {
    overrides = JSON.parse(store()?.getString?.(OVERRIDES_KEY) ?? '{}') as Record<string, boolean>;
  } catch {
    overrides = {};
  }
  return overrides;
}

export function flag(name: MapFlag): boolean {
  if (isSafeMode() && POST_M1_FLAGS.has(name)) return false;
  if (disabled.has(name)) return false;
  const o = loadOverrides()[name];
  return o ?? MAP_FLAGS[name];
}

/** E2 (QA builds only): flip one flag for this device, persisted. Safe Mode still wins. */
export function setFlagOverride(name: MapFlag, value: boolean): void {
  const next = { ...loadOverrides(), [name]: value };
  overrides = next;
  try {
    store()?.set(OVERRIDES_KEY, JSON.stringify(next));
  } catch {
    // in-memory only
  }
}

export function hasFlagOverride(name: MapFlag): boolean {
  return loadOverrides()[name] != null;
}

/** Turn a flag off for this process (circuit breaker or a failed gate). */
export function disableFlag(name: MapFlag, why: string, source = 'manual'): void {
  if (!disabled.has(name)) {
    disabled.set(name, why);
    breakerLog.push(`${new Date().toISOString()} ${name} OFF (${source}): ${why}`);
    console.warn(`[mapFlags] ${name} disabled: ${why}`);
  }
}

export function disabledFlags(): Record<string, string> {
  return Object.fromEntries(disabled);
}

/**
 * Circuit breaker (spec D8): run `fn`; after MAX_FAILURES exceptions the flag is
 * disabled and `fallback` is used from then on. Never throws.
 */
export function guarded<T>(name: MapFlag, fn: () => T, fallback: T): T {
  if (!flag(name)) return fallback;
  try {
    return fn();
  } catch (e: unknown) {
    // s3: three exceptions from one feature inside 60 s trip the breaker.
    const now = Date.now();
    const recent = (failures.get(name) ?? []).filter((t) => now - t <= BREAKER_WINDOW_MS);
    recent.push(now);
    failures.set(name, recent);
    if (recent.length >= BREAKER_TRIPS) disableFlag(name, `threw ${recent.length}x in ${BREAKER_WINDOW_MS / 1000}s: ${String(e)}`, 'breaker');
    else console.warn(`[mapFlags] ${name} threw (${recent.length}/${BREAKER_TRIPS}): ${String(e)}`);
    return fallback;
  }
}
