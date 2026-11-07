/** B2 — free-snap client: batching, bounded offset, decay, stale, 429. */
import {
  SNAP_BATCH_MAX,
  SNAP_MAX_OFFSET_M,
  SNAP_STALE_MS,
  decayOffset,
  isStale,
  pushBatch,
  requestSnap,
  snapOffset,
} from '../src/utils/freeSnap';

const P = (lat: number, lng: number) => ({ lat, lng });

describe('freeSnap client', () => {
  it('keeps the batch bounded at 100 points, newest last', () => {
    let b: ReturnType<typeof P>[] = [];
    for (let i = 0; i < 150; i += 1) b = pushBatch(b, P(i, 0));
    expect(b).toHaveLength(SNAP_BATCH_MAX);
    expect(b[b.length - 1].lat).toBe(149);
  });

  it('clamps the correction to the property line', () => {
    const free = P(18.52, 73.85);
    // Snapped point 100 m north: the offset is clamped to 25 m.
    const off = snapOffset(free, P(free.lat + 100 / 111_320, free.lng))!;
    const appliedM = Math.hypot(off.dLatDeg * 111_320, off.dLngDeg * 111_320);
    expect(appliedM).toBeCloseTo(SNAP_MAX_OFFSET_M, 3);
  });

  it('decays the held offset and drops it entirely when stale', () => {
    const off = { dLatDeg: 0.0001, dLngDeg: 0 };
    expect(decayOffset(off, 0)).toEqual(off);
    const half = decayOffset(off, 10_000);
    expect(Math.abs(half.dLatDeg)).toBeLessThan(Math.abs(off.dLatDeg));
    expect(decayOffset(off, SNAP_STALE_MS)).toEqual({ dLatDeg: 0, dLngDeg: 0 });
    expect(decayOffset(null, 0)).toEqual({ dLatDeg: 0, dLngDeg: 0 });
    expect(isStale(0, SNAP_STALE_MS + 1)).toBe(true);
    expect(isStale(0, 1000)).toBe(false);
  });

  it('returns null on a failed request and retries one 429', async () => {
    let n = 0;
    const flaky = (async () => {
      n += 1;
      if (n === 1) return { ok: false, status: 429, json: async () => ({}) } as Response;
      return { ok: true, status: 200, json: async () => ({ points: [{ lat: 1, lng: 2 }] }) } as Response;
    }) as unknown as typeof fetch;
    const out = await requestSnap([P(1, 2)], { fetchImpl: flaky });
    expect(out).toEqual([{ lat: 1, lng: 2 }]);
    expect(n).toBe(2);

    const denied = (async () => ({ ok: false, status: 401, json: async () => ({}) })) as unknown as typeof fetch;
    expect(await requestSnap([P(1, 2)], { fetchImpl: denied })).toBeNull();
    // A body with the wrong length is rejected, never half-applied.
    const short = (async () => ({ ok: true, status: 200, json: async () => ({ points: [] }) })) as unknown as typeof fetch;
    expect(await requestSnap([P(1, 2)], { fetchImpl: short })).toBeNull();
  });
});
