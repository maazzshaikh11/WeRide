/**
 * Teleport guard for live route recalculation.
 *
 * A single wild GPS fix (cold start, cached garbage replayed with a fresh
 * timestamp, all with a small reported accuracy) must not reroute the whole
 * ride: one poisoned request replaces the real road route with a
 * straight-line fallback, and with no further movement the poison sticks.
 *
 * Rule: the first origin is always accepted; afterwards an origin implying
 * impossible bike speed is held back until the new area proves stable across
 * consecutive fixes. The last good route keeps showing meanwhile.
 */
import { haversineMeters } from './geoUtils';

export interface OriginGuard {
  /**
   * True when `origin` may be used for a recalculation request.
   * `nowMs` defaults to Date.now() and is injectable for tests.
   */
  allow(origin: { lat: number; lng: number }, nowMs?: number): boolean;
  /**
   * Anchor the guard to a known-good origin (e.g. the start of the route
   * already on screen) without spending a request. A later origin implying
   * impossible speed from the anchor is held back.
   */
  seed(origin: { lat: number; lng: number }, nowMs?: number): void;
}

/** No bike covers ground faster than this; above it the fix is a glitch. */
export const MAX_ROUTE_SPEED_MPS = 150; // 540 km/h
/** Below this distance GPS jitter rules — route normally. */
export const TELEPORT_MIN_M = 5000;
/** Accept a far origin after this many consecutive steady fixes there. */
const STABLE_FIXES = 5;
/** Fixes within this radius of the held-back candidate count as "same area". */
const STABLE_RADIUS_M = 1000;

export function createOriginGuard(): OriginGuard {
  let lastRouted: { origin: { lat: number; lng: number }; atMs: number } | null = null;
  let candidate: { origin: { lat: number; lng: number }; count: number } | null = null;

  const accept = (origin: { lat: number; lng: number }, nowMs: number): boolean => {
    lastRouted = { origin, atMs: nowMs };
    candidate = null;
    return true;
  };

  return {
    seed(origin: { lat: number; lng: number }, nowMs: number = Date.now()): void {
      lastRouted = { origin, atMs: nowMs };
      candidate = null;
    },
    allow(origin: { lat: number; lng: number }, nowMs: number = Date.now()): boolean {
      if (!lastRouted) return accept(origin, nowMs);
      const d = haversineMeters(lastRouted.origin.lat, lastRouted.origin.lng, origin.lat, origin.lng);
      if (d < TELEPORT_MIN_M) return accept(origin, nowMs);
      const dtS = Math.max(1, (nowMs - lastRouted.atMs) / 1000);
      if (d / dtS <= MAX_ROUTE_SPEED_MPS) return accept(origin, nowMs);
      // Impossible jump: hold back until the new area is stable.
      if (
        candidate &&
        haversineMeters(candidate.origin.lat, candidate.origin.lng, origin.lat, origin.lng) < STABLE_RADIUS_M
      ) {
        candidate.count += 1;
        if (candidate.count >= STABLE_FIXES) return accept(origin, nowMs);
        return false;
      }
      candidate = { origin, count: 1 };
      return false;
    },
  };
}
