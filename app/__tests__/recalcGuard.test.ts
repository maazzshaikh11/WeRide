/**
 * Teleport guard: one wild fix must not reroute the whole ride.
 * Pure logic (injectable clock), no React.
 */
import { createOriginGuard, MAX_ROUTE_SPEED_MPS, TELEPORT_MIN_M } from '../src/utils/recalcGuard';

const LAND = { lat: 19.26, lng: 72.96 }; // near Kasarvadavali
const SEA = { lat: 18.4161, lng: 70.0331 }; // ~300 km away, in the sea

describe('createOriginGuard', () => {
  it('accepts the first origin and nearby movement unconditionally', () => {
    const g = createOriginGuard();
    expect(g.allow(LAND, 0)).toBe(true);
    expect(g.allow({ lat: 19.261, lng: 72.961 }, 60_000)).toBe(true);
  });

  it('holds back an impossible jump and keeps holding while it jumps around', () => {
    const g = createOriginGuard();
    expect(g.allow(LAND, 0)).toBe(true);
    // 300 km in 10 s ≈ 30 km/s: impossible for a bike.
    expect(g.allow(SEA, 10_000)).toBe(false);
    expect(g.allow({ lat: 18.5, lng: 70.1 }, 20_000)).toBe(false);
  });

  it('accepts fast-but-possible movement and slow far drift', () => {
    const g = createOriginGuard();
    expect(g.allow(LAND, 0)).toBe(true);
    // 10 km in 5 min = 33 m/s: fast highway riding, allowed.
    expect(g.allow({ lat: 19.35, lng: 72.96 }, 300_000)).toBe(true);
  });

  it('accepts a far origin once the new area proves stable', () => {
    const g = createOriginGuard();
    expect(g.allow(LAND, 0)).toBe(true);
    expect(g.allow(SEA, 10_000)).toBe(false);
    let ok = false;
    for (let i = 1; i <= 5; i++) {
      ok = g.allow({ lat: SEA.lat + i * 0.0001, lng: SEA.lng }, 10_000 + i * 1000);
    }
    expect(ok).toBe(true);
    // After accepting, nearby movement routes normally again.
    expect(g.allow({ lat: SEA.lat + 0.001, lng: SEA.lng }, 100_000)).toBe(true);
  });

  it('seed anchors the guard without spending a request', () => {
    const g = createOriginGuard();
    g.seed(LAND, 0);
    // Same-area movement routes normally.
    expect(g.allow({ lat: 19.261, lng: 72.961 }, 60_000)).toBe(true);
    // A wild first fix after seeding is held back.
    const g2 = createOriginGuard();
    g2.seed(LAND, 0);
    expect(g2.allow(SEA, 10_000)).toBe(false);
  });

  it('constants are sane bike physics', () => {
    expect(MAX_ROUTE_SPEED_MPS).toBeGreaterThanOrEqual(83); // ≥ 300 km/h ceiling
    expect(TELEPORT_MIN_M).toBeGreaterThanOrEqual(1000);
  });
});
