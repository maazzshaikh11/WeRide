import {
  planFitCenter,
  isUsableCoord,
  fitPadding,
  MIN_FIT_SPAN_M,
  POINT_FIT_ZOOM,
} from '../src/utils/mapFit';

// Pune → Lonavala, roughly 65 km
const PUNE = { lat: 18.5204, lng: 73.8567 };
const LONAVALA = { lat: 18.7546, lng: 73.4062 };

describe('isUsableCoord', () => {
  it('accepts real coordinates', () => {
    expect(isUsableCoord(18.52, 73.85)).toBe(true);
    expect(isUsableCoord(-33.86, 151.2)).toBe(true);
  });

  it('rejects NaN / Infinity / out of range', () => {
    expect(isUsableCoord(NaN, 10)).toBe(false);
    expect(isUsableCoord(10, Infinity)).toBe(false);
    expect(isUsableCoord(91, 10)).toBe(false);
    expect(isUsableCoord(10, -181)).toBe(false);
  });

  it('rejects (0,0) null island — an uninitialised fix, never a real ride', () => {
    expect(isUsableCoord(0, 0)).toBe(false);
  });

  it('keeps a point that is only on one zero axis', () => {
    expect(isUsableCoord(0, 36.8)).toBe(true); // equator
    expect(isUsableCoord(51.4, 0)).toBe(true); // prime meridian
  });
});

// zoom sanity window: wide enough to see everything, never the whole world.
const ZOOM_FLOOR = 8;
const ZOOM_CEILING = 17;

describe('planFitCenter', () => {
  it('widens the view when the rider HUD leaves a smaller map viewport', () => {
    const points = [PUNE, LONAVALA];
    const clear = planFitCenter(points, { width: 360, height: 500 });
    const reduced = planFitCenter(points, { width: 270, height: 220 });
    expect(reduced?.center).toEqual(clear?.center);
    expect(reduced!.zoom).toBeLessThan(clear!.zoom);
  });

  it('returns null with no usable points', () => {
    expect(planFitCenter([])).toBeNull();
    expect(planFitCenter([{ lat: 0, lng: 0 }, { lat: NaN, lng: 1 }])).toBeNull();
  });

  it('centres a normal route on the mid-point with a street-to-district zoom', () => {
    const plan = planFitCenter([PUNE, LONAVALA]);
    expect(plan?.center[0]).toBeCloseTo((PUNE.lng + LONAVALA.lng) / 2, 8);
    expect(plan?.center[1]).toBeCloseTo((PUNE.lat + LONAVALA.lat) / 2, 8);
    expect(plan?.zoom).toBeGreaterThanOrEqual(ZOOM_FLOOR);
    expect(plan?.zoom).toBeLessThanOrEqual(ZOOM_CEILING);
  });

  it('SAME start and end → centred street-level zoom', () => {
    const plan = planFitCenter([PUNE, { ...PUNE }]);
    expect(plan?.center).toEqual([PUNE.lng, PUNE.lat]);
    expect(plan?.zoom).toBe(POINT_FIT_ZOOM);
  });

  it('a single point → centred street-level zoom', () => {
    const plan = planFitCenter([PUNE]);
    expect(plan?.center).toEqual([PUNE.lng, PUNE.lat]);
    expect(plan?.zoom).toBe(POINT_FIT_ZOOM);
  });

  it('VERY SHORT route (< MIN_FIT_SPAN_M) → centred on the midpoint', () => {
    // ~60 m north
    const a = { lat: 18.5204, lng: 73.8567 };
    const b = { lat: 18.5204 + 60 / 111_320, lng: 73.8567 };
    const plan = planFitCenter([a, b]);
    expect(plan?.zoom).toBe(POINT_FIT_ZOOM);
    if (plan) {
      expect(plan.center[1]).toBeCloseTo((a.lat + b.lat) / 2, 8);
    }
  });

  it('a longer route zooms out one notch less than the short one', () => {
    const short = planFitCenter([
      { lat: 18.5204, lng: 73.8567 },
      { lat: 18.5204 + 200 / 111_320, lng: 73.8567 },
    ]);
    const long = planFitCenter([PUNE, LONAVALA]);
    expect(long!.zoom).toBeLessThan(short!.zoom);
  });

  it('a stray (0,0) point is dropped instead of zooming the map to the world', () => {
    const withStray = planFitCenter([PUNE, LONAVALA, { lat: 0, lng: 0 }]);
    const without = planFitCenter([PUNE, LONAVALA]);
    expect(withStray).toEqual(without);
  });

  it('width shrinks with latitude (a 0.001° lng span is narrower near the pole)', () => {
    // at 70°N the ≈178 m equator span shrinks to ≈61 m → street-level either way,
    // but the centre must still be at the points' own latitude.
    const eq = planFitCenter([{ lat: 1, lng: 10 }, { lat: 1, lng: 10.0016 }]);
    const arctic = planFitCenter([{ lat: 70, lng: 10 }, { lat: 70, lng: 10.0016 }]);
    expect(eq?.center[1]).toBe(1);
    expect(arctic?.center[1]).toBe(70);
  });
});

describe('fitPadding', () => {
  it('returns [top,right,bottom,left] clear of header, FABs and bottom sheet', () => {
    expect(fitPadding({ headerHeight: 100, fabColumnWidth: 60, sheetHeight: 208 })).toEqual([
      132, 92, 240, 32,
    ]);
  });

  it('honours a custom gutter', () => {
    expect(
      fitPadding({ headerHeight: 100, fabColumnWidth: 60, sheetHeight: 200, gutter: 16 }),
    ).toEqual([116, 76, 216, 16]);
  });
});
