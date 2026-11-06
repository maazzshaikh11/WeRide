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
  /** M2: snap/heading/prediction pipeline. */
  'nav.pipeline': false,
  /** M2.3/M2.5-G7: bounded step + measurement while held. OFF until G7 passes
   *  (S3 step excess 18.5 m, caused upstream by the stale filter speed).
   *  One name everywhere: tracking.holdFix. */
  'tracking.holdFix': false,
  /** M3: screen-fixed own marker while following. */
  'own.overlayMarker': false,
  /** M4: motion-track driven crew layer. */
  'crew.motion': false,
  /** M5: speed-adaptive zoom and maneuver boost. */
  'nav.zoom': false,
  /** M5: voice guidance. */
  'nav.voice': false,
  /** M5: alternate route lines and preview. */
  'nav.alternates': false,
  /** M7: dead-reckoning and "GPS weak". */
  'nav.gpsWeak': false,
  /** M8: Ola autocomplete behind the existing geocode path. */
  'search.provider': false,
  /** M8: saved places and recents. */
  'search.savedPlaces': false,
  /** M7.5: auto day/night style switch (default off per spec). */
  'style.autoDayNight': false,
  /** Section 7: in-app dev ride simulator (QA builds only). */
  'sim.enabled': false,
} as const;

export type MapFlag = keyof typeof MAP_FLAGS;

/** How many exceptions disable a flag (spec R3: a gate that fails twice). */
const MAX_FAILURES = 2;

const failures = new Map<MapFlag, number>();
const disabled = new Map<MapFlag, string>();

export function flag(name: MapFlag): boolean {
  return MAP_FLAGS[name] && !disabled.has(name);
}

/** Turn a flag off for this process (circuit breaker or a failed gate). */
export function disableFlag(name: MapFlag, why: string): void {
  if (!disabled.has(name)) {
    disabled.set(name, why);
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
    const n = (failures.get(name) ?? 0) + 1;
    failures.set(name, n);
    if (n >= MAX_FAILURES) disableFlag(name, `threw ${n}x: ${String(e)}`);
    else console.warn(`[mapFlags] ${name} threw (${n}/${MAX_FAILURES}): ${String(e)}`);
    return fallback;
  }
}
