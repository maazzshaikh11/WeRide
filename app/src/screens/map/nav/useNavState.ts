/**
 * C2 — lifecycle-safe hook over NavStateAdapter. Unwired by design; the caller
 * gates it with `flag('nav.pipeline')` (Safe Mode turns that off automatically).
 */
import { useEffect, useRef, useState } from 'react';
import type { VerifiedLocation } from '../../../models/verifiedLocation';
import { NavState, NavStateAdapter, routeKey } from './navState';
import { T } from '../mapTuning';
import { RoutePath } from './navPipeline';

const monotonicNow = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

export function useNavState(
  fix: VerifiedLocation | null,
  route: RoutePath | null,
  enabled: boolean,
  now: () => number = monotonicNow,
): NavState | null {
  const key = routeKey(route);
  const ref = useRef<{ key: string; adapter: NavStateAdapter } | null>(null);
  if (!ref.current || ref.current.key !== key) ref.current = { key, adapter: new NavStateAdapter() };
  const adapter = ref.current.adapter;

  // Unmount / adapter swap: forget the motion state (no timers to leak).
  useEffect(() => () => adapter.reset(), [adapter]);

  const time = now();
  const state = enabled ? adapter.update(fix, route, time) : null;
  const source = state?.sourceAtMs;
  const [, force] = useState(0);

  // If GPS goes silent there may be no further render to notice the loss.
  // Wake at the weak threshold, then only until dead reckoning stops.
  useEffect(() => {
    if (source == null) return;
    let timer: ReturnType<typeof setTimeout>;
    const schedule = () => {
      const age = now() - source;
      if (age > T.DEADRECKON_MAX_MS) return;
      const delay = age <= T.GPS_WEAK_AFTER_MS
        ? T.GPS_WEAK_AFTER_MS + 1 - age
        : Math.min(1000, T.DEADRECKON_MAX_MS + 1 - age);
      timer = setTimeout(() => {
        force((n) => n + 1);
        schedule();
      }, Math.max(1, delay));
    };
    schedule();
    return () => clearTimeout(timer);
  }, [source, now]);
  return state;
}
