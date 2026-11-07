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

describe('freeSnap usage caps (B2)', () => {
  const { SNAP_INTERVAL_MS, SNAP_MAX_CALLS_PER_RIDE, SNAP_STALE_MS, heldOffset, recordSnap, resetSnapSession, snapDue, snapOffsetAt, snapStats } =
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- CJS in jest
    require('../src/utils/freeSnap') as typeof import('../src/utils/freeSnap');

  it('spaces calls by 10 s', () => {
    resetSnapSession();
    expect(snapDue(0)).toBe(true);
    recordSnap({ dLatDeg: 0, dLngDeg: 0 }, 0);
    expect(snapDue(SNAP_INTERVAL_MS - 1)).toBe(false);
    expect(snapDue(SNAP_INTERVAL_MS)).toBe(true);
  });

  it('stops at 300 calls per ride', () => {
    resetSnapSession();
    for (let i = 0; i < SNAP_MAX_CALLS_PER_RIDE; i += 1) recordSnap(null, i * SNAP_INTERVAL_MS);
    expect(snapStats().calls).toBe(SNAP_MAX_CALLS_PER_RIDE);
    expect(snapStats().capped).toBe(true);
    expect(snapDue(SNAP_MAX_CALLS_PER_RIDE * SNAP_INTERVAL_MS)).toBe(false);
  });

  it('holds a fresh correction flat and drops it after 15 s', () => {
    resetSnapSession();
    const off = { dLatDeg: 0.0001, dLngDeg: 0 };
    recordSnap(off, 1000);
    expect(snapOffsetAt(1000)).toEqual(off);
    expect(snapOffsetAt(1000 + SNAP_STALE_MS)).toEqual(off); // still within the hold
    expect(snapOffsetAt(1000 + SNAP_STALE_MS + 1)).toEqual({ dLatDeg: 0, dLngDeg: 0 });
    expect(heldOffset(off, 0)).toEqual(off);
  });

  it('reports the applied offset for the diagnostics line', () => {
    resetSnapSession();
    recordSnap({ dLatDeg: 0.0001, dLngDeg: 0 }, 0);
    const s = snapStats();
    expect(s.calls).toBe(1);
    expect(s.lastOffsetM).toBeGreaterThan(10); // ~11 m
    resetSnapSession();
    expect(snapStats().calls).toBe(0);
  });
});

/** The server's /snap is authenticated: without the header every call is rejected. */
describe('requestSnap auth', () => {
  it('routes the call through authedFetch with the rider token', async () => {
    const tokenSource = jest.fn(async () => 't-123');
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ points: [P(1, 2)] }), { status: 200, headers: { 'Content-Type': 'application/json' } }),
    );
    const out = await requestSnap([P(1, 2)], { tokenSource });
    expect(out).toEqual([{ lat: 1, lng: 2 }]);
    const headers = (fetchSpy.mock.calls[0][1] as RequestInit).headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer t-123');
    expect(tokenSource).toHaveBeenCalled();
    fetchSpy.mockRestore();
  });
});
