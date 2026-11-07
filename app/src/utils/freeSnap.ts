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
export const SNAP_BATCH_MAX = 100;
export const SNAP_MAX_OFFSET_M = 25;
export const SNAP_STALE_MS = 5000;
export const SNAP_DECAY_TAU_MS = 10_000;
export const SNAP_MAX_RETRIES = 2;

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
export async function requestSnap(points: Pt[], opts: { fetchImpl?: typeof fetch; now?: () => number } = {}): Promise<Pt[] | null> {
  if (!points.length || points.length > SNAP_BATCH_MAX) return null;
  const f = opts.fetchImpl ?? (typeof fetch === 'function' ? fetch : null);
  if (!f) return null;
  const url = `${(opts as { baseUrl?: string }).baseUrl ?? ''}/snap`;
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
