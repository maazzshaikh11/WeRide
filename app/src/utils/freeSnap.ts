/**
 * B2 — client side of Ola SnapToRoad (free-snap). Behind `nav.freeSnap` (OFF by
 * default: the server proxy is built, but the provider's response shape has not
 * been verified against a live key, so nothing here is allowed to move the puck
 * until that run happens).
 *
 * Rules that keep it safe:
 *  - only the points of an off-route streak are batched, at most 100 per request;
 *  - the correction is an OFFSET, clamped to SNAP_MAX_OFFSET_M and decaying with
 *    time, so a stale or wrong answer can never teleport the rider;
 *  - a response older than SNAP_STALE_MS, a 429 after its retries, or any other
 *    failure returns null and the caller keeps the free position.
 */
import { authedFetch, type TokenSource } from '../services/idToken';

export const SNAP_BATCH_MAX = 100;
export const SNAP_MAX_OFFSET_M = 25;
/**
 * Usage caps (B2): a free-riding group must not hammer the provider. One call per
 * 10 s per rider, and at most 300 calls per ride — after that the puck simply
 * keeps the raw position. The server enforces its own per-user quota on top.
 */
export const SNAP_INTERVAL_MS = 10_000;
export const SNAP_MAX_CALLS_PER_RIDE = 300;
/** A held correction is dropped when no fresh snap arrived for this long. */
export const SNAP_STALE_MS = 15_000;
export const SNAP_DECAY_TAU_MS = 10_000;
export const SNAP_MAX_RETRIES = 2;
/** After a failed call, wait this long before trying again (a down provider must
 *  not be retried every 10 s). */
export const SNAP_FAIL_BACKOFF_MS = 30_000;

export interface Pt {
  lat: number;
  lng: number;
}

const M_LAT = 111_320;

/** Metres between two points (local tangent plane; fine at these offsets). */
export function meters(a: Pt, b: Pt): number {
  const dN = (b.lat - a.lat) * M_LAT;
  const dE = (b.lng - a.lng) * M_LAT * Math.cos((a.lat * Math.PI) / 180);
  return Math.hypot(dN, dE);
}

/** Append to a bounded batch (oldest dropped). */
export function pushBatch(batch: Pt[], p: Pt, max = SNAP_BATCH_MAX): Pt[] {
  const next = [...batch, { lat: p.lat, lng: p.lng }];
  return next.length > max ? next.slice(next.length - max) : next;
}

/**
 * The offset to apply to the free position so it lands on the snapped point,
 * clamped to SNAP_MAX_OFFSET_M. Null when either coordinate is non-finite.
 */
export function snapOffset(free: Pt, snapped: Pt, maxM = SNAP_MAX_OFFSET_M): { dLatDeg: number; dLngDeg: number } | null {
  if (![free.lat, free.lng, snapped.lat, snapped.lng].every(Number.isFinite)) return null;
  const dN = (snapped.lat - free.lat) * M_LAT;
  const dE = (snapped.lng - free.lng) * M_LAT * Math.cos((free.lat * Math.PI) / 180);
  const d = Math.hypot(dN, dE);
  if (d === 0) return { dLatDeg: 0, dLngDeg: 0 };
  const k = Math.min(1, maxM / d);
  return {
    dLatDeg: (snapped.lat - free.lat) * k,
    dLngDeg: (snapped.lng - free.lng) * k,
  };
}

/** The held offset: flat while fresh, then 0 (a plateau, not a drift, so the
 *  puck does not wobble between the 10 s snaps). */
export function heldOffset(
  offset: { dLatDeg: number; dLngDeg: number } | null,
  ageMs: number,
  maxAgeMs = SNAP_STALE_MS,
): { dLatDeg: number; dLngDeg: number } {
  if (!offset || ageMs > maxAgeMs) return { dLatDeg: 0, dLngDeg: 0 };
  return offset;
}

/** Exponential decay of the held offset; 0 after SNAP_STALE_MS. */
export function decayOffset(offset: { dLatDeg: number; dLngDeg: number } | null, ageMs: number): { dLatDeg: number; dLngDeg: number } {
  if (!offset || ageMs >= SNAP_STALE_MS) return { dLatDeg: 0, dLngDeg: 0 };
  const k = Math.exp(-Math.max(0, ageMs) / SNAP_DECAY_TAU_MS);
  return { dLatDeg: offset.dLatDeg * k, dLngDeg: offset.dLngDeg * k };
}

export function isStale(snapAtMs: number, nowMs: number, maxAgeMs = SNAP_STALE_MS): boolean {
  return !Number.isFinite(snapAtMs) || nowMs - snapAtMs > maxAgeMs;
}

/**
 * POST the batch to the server proxy. Returns the snapped points aligned with
 * the input, or null. Backs off once on 429; never throws.
 */
export async function requestSnap(points: Pt[], opts: { fetchImpl?: typeof fetch; tokenSource?: TokenSource; now?: () => number; baseUrl?: string } = {}): Promise<Pt[] | null> {
  if (!points.length || points.length > SNAP_BATCH_MAX) return null;
  const f = opts.fetchImpl
    // server-side the endpoint is authenticated; without the header every call was rejected
    ?? (typeof fetch === 'function' ? ((url: string, init: RequestInit) => authedFetch(url, init, opts.tokenSource)) : null);
  if (!f) return null;
  const url = `${(opts.baseUrl ?? '').replace(/\/+$/, '')}/snap`;
  for (let attempt = 0; attempt <= SNAP_MAX_RETRIES; attempt += 1) {
    try {
      const res = await f(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ points }),
      });
      if (res.status === 429 && attempt < SNAP_MAX_RETRIES) {
        await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
        continue;
      }
      if (!res.ok) return null;
      const body = (await res.json()) as { points?: unknown };
      if (!Array.isArray(body?.points)) return null;
      const out = body.points
        .map((p) => ({ lat: Number((p as Pt)?.lat), lng: Number((p as Pt)?.lng) }))
        .filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng));
      return out.length === points.length ? out : null;
    } catch {
      return null;
    }
  }
  return null;
}


// ---------------------------------------------------------------- ride session

export interface SnapStats {
  calls: number;
  /** Metres of correction applied by the last snap (0 when none). */
  lastOffsetM: number;
  lastAtMs: number;
  /** True once the per-ride cap has been reached (raw position from then on). */
  capped: boolean;
}

interface SessionState {
  calls: number;
  lastAtMs: number;
  lastOffsetM: number;
  offset: { dLatDeg: number; dLngDeg: number } | null;
  offsetAtMs: number;
  failedAtMs: number;
}

const freshSession = (): SessionState => ({ calls: 0, lastAtMs: 0, lastOffsetM: 0, offset: null, offsetAtMs: 0, failedAtMs: 0 });

let session: SessionState = freshSession();

/** Call when a ride starts (or the rider changes): the caps are per ride. */
export function resetSnapSession(): void {
  session = freshSession();
}

/** Is another request allowed now? (10 s spacing, 300 per ride.) */
export function snapDue(nowMs: number): boolean {
  if (session.calls >= SNAP_MAX_CALLS_PER_RIDE) return false;
  // A recent failure backs off: the provider being down is not retried every tick.
  if (session.failedAtMs > 0 && nowMs - session.failedAtMs < SNAP_FAIL_BACKOFF_MS) return false;
  // `calls` (not the timestamp) is the "never called" sentinel: 0 is a valid clock.
  return session.calls === 0 || nowMs - session.lastAtMs >= SNAP_INTERVAL_MS;
}

/** Record a successful call and the correction it produced. */
export function recordSnap(offset: { dLatDeg: number; dLngDeg: number } | null, nowMs: number): void {
  session.calls += 1;
  session.lastAtMs = nowMs;
  session.offset = offset;
  session.offsetAtMs = nowMs;
  session.lastOffsetM = offset
    ? Math.hypot(offset.dLatDeg * 111_320, offset.dLngDeg * 111_320 * Math.cos((18.52 * Math.PI) / 180))
    : 0;
}

/** Record a failed call (backs off for SNAP_FAIL_BACKOFF_MS). */
export function recordSnapFailure(nowMs: number): void {
  session.failedAtMs = nowMs;
}

/** The correction to apply to the free position right now (0 when stale/capped). */
export function snapOffsetAt(nowMs: number): { dLatDeg: number; dLngDeg: number } {
  return heldOffset(session.offset, nowMs - session.offsetAtMs);
}

export function snapStats(): SnapStats {
  return {
    calls: session.calls,
    lastOffsetM: Math.round(session.lastOffsetM * 10) / 10,
    lastAtMs: session.lastAtMs,
    capped: session.calls >= SNAP_MAX_CALLS_PER_RIDE,
  };
}
