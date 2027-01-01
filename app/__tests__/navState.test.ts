/** C2 — shared nav state adapter (pure) + hook lifecycle. */
import React from 'react';
import { act, create } from 'react-test-renderer';
import { NavStateAdapter, followTarget, routeKey } from '../src/screens/map/nav/navState';
import { useNavState } from '../src/screens/map/nav/useNavState';
import { T } from '../src/screens/map/mapTuning';
import { verifiedLocationFromJson } from '../src/models/verifiedLocation';

const O = { lat: 18.52, lng: 73.85 };
const M_LAT = 1 / 111_320;
const north = (m: number) => ({ lat: O.lat + m * M_LAT, lng: O.lng });
const ROUTE: Array<[number, number]> = Array.from({ length: 6 }, (_, i) => [north(i * 1000).lat, north(i * 1000).lng]);
const fix = (m: number, speed = 12, heading = 0) =>
  verifiedLocationFromJson({
    rider_id: 'me', group_id: 'g', timestamp_hlc: `${m}`, lat: north(m).lat, lng: north(m).lng,
    speed_mps: speed, heading_deg: heading, spoof_flag: false, nis_score: 1, accuracy_m: 5,
  });

describe('NavStateAdapter', () => {
  it('first fix with a route snaps and reports progress', () => {
    const a = new NavStateAdapter();
    const s = a.update(fix(0), ROUTE, 1000)!;
    expect(s.onRoute).toBe(true);
    expect(s.alongM).toBeGreaterThanOrEqual(0);
    expect(Math.abs((s.lat - O.lat) * 111_320)).toBeLessThan(30);
    expect(s.target).toEqual({ lat: s.lat, lng: s.lng });
  });

  it('one predictor only: the target never sits further than PRED_MAX_M ahead of the snapped point', () => {
    const a = new NavStateAdapter();
    a.update(fix(0), ROUTE, 0);
    const s = a.update(fix(12, 35), ROUTE, 1000)!;
    // The camera target is the ONE prediction: it may sit at most PRED_MAX_M past
    // the fix that produced it (never a second, compounded prediction).
    const f = fix(12);
    expect(Math.hypot((s.target.lat - f.lat) * 111_320, (s.target.lng - f.lng) * 111_320)).toBeLessThanOrEqual(T.PRED_MAX_M + 1);
  });

  it('a repeated identical fix does not restart the chase', () => {
    const a = new NavStateAdapter();
    const f = fix(0);
    a.update(f, ROUTE, 0);
    const first = a.update(f, ROUTE, 500)!;
    const again = a.update(f, ROUTE, 600)!;
    expect(again.lat).toBeCloseTo(first.lat, 10);
  });

  it('goes weak after 3 s without a fix and freezes after the dead-reckon cap', () => {
    const a = new NavStateAdapter();
    a.update(fix(0), ROUTE, 0);
    expect(a.update(null, ROUTE, 2000)!.gpsWeak).toBe(false);
    expect(a.update(null, ROUTE, 3500)!.gpsWeak).toBe(true);
    const frozen = a.update(null, ROUTE, T.DEADRECKON_MAX_MS + 1000)!;
    expect(frozen.lat).toBeCloseTo(north(0).lat, 6);
  });

  it('no route: off-route, still a usable position', () => {
    const a = new NavStateAdapter();
    const s = a.update(fix(120), null, 0)!;
    expect(s.onRoute).toBe(false);
    expect(s.alongM).toBe(-1);
  });

  it('rejects non-finite input and keeps the last state', () => {
    const a = new NavStateAdapter();
    a.update(fix(0), ROUTE, 0);
    const bad = { ...fix(0), lat: NaN } as any;
    expect(a.update(bad, ROUTE, 1000)!.lat).toBeCloseTo(north(0).lat, 6);
  });

  it('heading wraps and never spins at rest', () => {
    const a = new NavStateAdapter();
    a.update(fix(0, 12, 359), null, 0);
    const s = a.update(fix(12, 0.4, 1), null, 1000)!;
    expect(s.heading).toBeGreaterThanOrEqual(0);
    expect(s.heading).toBeLessThan(360);
    expect(Math.abs(((s.heading - 359 + 540) % 360) - 180)).toBeLessThanOrEqual(1);
  });

  it('reset forgets everything (route change / ride reset)', () => {
    const a = new NavStateAdapter();
    a.update(fix(0), ROUTE, 0);
    a.reset();
    expect(a.current).toBeNull();
    expect(a.update(null, ROUTE, 1000)).toBeNull();
  });

  it('routeKey changes with the polyline, not with object identity', () => {
    expect(routeKey(ROUTE)).toBe(routeKey([...ROUTE]));
    expect(routeKey(ROUTE)).not.toBe(routeKey(ROUTE.slice(0, 3)));
    expect(routeKey(null)).toBe('');
  });

  it('routeKey changes on a reroute that keeps the endpoints and the count', () => {
    // Same first/last, same length, different line in the middle (a real reroute).
    const rerouted = ROUTE.map(([lat, lng], i) => (i >= 1 && i <= 4 ? [lat, lng + 0.004] as [number, number] : [lat, lng] as [number, number]));
    expect(rerouted.length).toBe(ROUTE.length);
    expect(rerouted[0]).toEqual(ROUTE[0]);
    expect(rerouted[rerouted.length - 1]).toEqual(ROUTE[ROUTE.length - 1]);
    expect(routeKey(rerouted)).not.toBe(routeKey(ROUTE));
  });
});

describe('useNavState', () => {
  it('warns even when the GPS stream goes silent and stops ticking after the cap', () => {
    jest.useFakeTimers();
    const states: boolean[] = [];
    function Silent() {
      const state = useNavState(fix(0), ROUTE, true, Date.now);
      states.push(Boolean(state?.gpsWeak));
      return null;
    }
    let tree!: ReturnType<typeof create>;
    try {
      act(() => { tree = create(React.createElement(Silent)); });
      expect(states.at(-1)).toBe(false);
      act(() => { jest.advanceTimersByTime(T.GPS_WEAK_AFTER_MS + 1); });
      expect(states.at(-1)).toBe(true);
      act(() => { jest.advanceTimersByTime(T.DEADRECKON_MAX_MS); });
      const count = states.length;
      act(() => { jest.advanceTimersByTime(10000); });
      expect(states.length).toBe(count);
    } finally {
      act(() => { tree?.unmount(); });
      jest.useRealTimers();
    }
  });

  function Probe({ enabled, onState }: { enabled: boolean; onState: (s: unknown) => void }) {
    const s = useNavState(fix(0), ROUTE, enabled, () => 0);
    onState(s);
    return null;
  }

  it('returns null while disabled and a state when enabled', () => {
    const seen: Array<unknown> = [];
    let tree!: ReturnType<typeof create>;
    act(() => { tree = create(React.createElement(Probe, { enabled: false, onState: (s) => seen.push(s) })); });
    expect(seen.at(-1)).toBeNull();
    act(() => { tree.update(React.createElement(Probe, { enabled: true, onState: (s) => seen.push(s) })); });
    expect(seen.at(-1)).not.toBeNull();
    act(() => { tree.unmount(); });
  });
});

describe('followTarget (C3 wiring decision)', () => {
  it('returns the raw fix when the pipeline is disabled (flag-OFF identity)', () => {
    const f = { lat: 18.5, lng: 73.8, heading_deg: 42 };
    expect(followTarget(null, f)).toEqual({ lat: f.lat, lng: f.lng, heading: 42 });
  });

  it('returns the shared NavState target when enabled', () => {
    const a = new NavStateAdapter();
    const s = a.update(fix(24), ROUTE, 1000)!;
    expect(followTarget(s, fix(0))).toEqual({ lat: s.target.lat, lng: s.target.lng, heading: s.heading });
  });

  it('null when there is neither state nor fix', () => {
    expect(followTarget(null, null)).toBeNull();
  });
});

describe('A6 gpsWeak wiring', () => {
  it('the adapter reports weak past 3 s and the hook keeps ticking while weak', () => {
    const a = new NavStateAdapter();
    a.update(fix(0), ROUTE, 0);
    expect(a.isWeak(2000)).toBe(false);
    expect(a.isWeak(3500)).toBe(true);
    // Between fixes the dead-reckoned point advances, then freezes at the cap.
    const at4 = a.update(null, ROUTE, 4000)!;
    const at6 = a.update(null, ROUTE, 6000)!;
    const at9 = a.update(null, ROUTE, 9000)!;
    expect(at6.gpsWeak).toBe(true);
    expect(at9.lat).toBeCloseTo(at6.lat, 6); // frozen after DEADRECKON_MAX_MS
    expect(at4.gpsWeak).toBe(true);
  });

  it('liveStatus shows the gps-weak plate only when wired', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- CJS in jest
    const { liveStatus } = require('../src/screens/map/live/liveGeometry');
    const base = { own: { lat: 18.52, lng: 73.85 }, others: [] as never[] };
    expect(liveStatus({ ...base, gpsWeak: true } as any).key).toBe('gps-weak');
    expect(liveStatus({ ...base } as any).key).not.toBe('gps-weak');
    // Priority: a lost socket outranks a weak fix.
    expect(liveStatus({ ...base, gpsWeak: true, signalLost: true } as any).key).toBe('no-signal');
  });
});

describe('A7 speed-adaptive zoom', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- CJS in jest
  const { speedZoom } = require('../src/screens/map/camera/cameraController') as typeof import('../src/screens/map/camera/cameraController');

  it('interpolates the table, boosts near a stop, and never slews past the limit', () => {
    const z0 = T.FOLLOW_ZOOM_FALLBACK;
    // At rest the table says 18; from the fallback the slew caps the first step.
    const atRest = speedZoom(0, null, z0, 1);
    expect(atRest).toBeLessThanOrEqual(z0 + T.ZOOM_SLEW_PER_S + 1e-9);
    // Fast: zooms out, but one call can only slew 5 s worth (0.75) no matter
    // how long the gap was — the zoom can never jump.
    const fast = speedZoom(25, null, 18, 60);
    expect(fast).toBeCloseTo(18 - T.ZOOM_SLEW_PER_S * 5, 5);
    // A stop within 120 m boosts (tighter zoom) but the slew still applies.
    const boosted = speedZoom(8, 100, 17, 1);
    expect(boosted).toBeGreaterThan(speedZoom(8, null, 17, 1));
  });
});
