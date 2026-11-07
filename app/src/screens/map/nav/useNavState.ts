/**
 * C2 — lifecycle-safe hook over NavStateAdapter. Unwired by design; the caller
 * gates it with `flag('nav.pipeline')` (Safe Mode turns that off automatically).
 */
import { useEffect, useRef, useState } from 'react';
import type { VerifiedLocation } from '../../../models/verifiedLocation';
import { NavState, NavStateAdapter, routeKey } from './navState';
import { RoutePath } from './navPipeline';

export function useNavState(
  fix: VerifiedLocation | null,
  route: RoutePath | null,
  enabled: boolean,
  now: () => number = () => (typeof performance !== 'undefined' ? performance.now() : Date.now()),
): NavState | null {
  const key = routeKey(route);
  const ref = useRef<{ key: string; adapter: NavStateAdapter } | null>(null);
  if (!ref.current || ref.current.key !== key) ref.current = { key, adapter: new NavStateAdapter() };
  const adapter = ref.current.adapter;

  // Unmount / adapter swap: forget the motion state (no timers to leak).
  useEffect(() => () => adapter.reset(), [adapter]);

  // A6: while the fix is stale, tick once a second so the dead-reckoned point
  // advances (and freezes at the cap) and the plate can appear — the store only
  // re-renders on fixes, which is exactly when there are none.
  const weak = enabled && adapter.isWeak(now());
  const [, force] = useState(0);
  useEffect(() => {
    if (!weak) return undefined;
    const id = setInterval(() => force((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, [weak]);

  if (!enabled) return null;
  return adapter.update(fix, route, now());
}
