/**
 * Item 0 — escape hatches. Every tracking change made since the last installed
 * APK has a flag whose OFF state restores the old behaviour exactly.
 */
jest.mock('../src/permissions', () => ({ requestLocationPermission: jest.fn(async () => true) }));

import { Ekf } from '../src/ekf';
import { TrackingService } from '../src/trackingService';

const M_LAT = 1 / 111_320;

function make(opts: { realDt?: boolean; cleanInput?: boolean } = {}) {
  const predict = jest.fn();
  const update = jest.fn();
  const ekf = {
    lat: 18.52, lng: 73.85, speed: 10, heading: 0, nisScore: 0, accuracyM: 5, spoofFlag: false,
    P: new Array(16).fill(0),
    toState: () => ({ lat: 18.52, lng: 73.85, speed: 10, heading: 0, p: new Array(16).fill(0), spoofFlag: false, nisScore: 0 }),
    predict, update, updateSpeed: jest.fn(), initialize: jest.fn(), reacquire: jest.fn(),
  };
  const sensors = {
    start: jest.fn(async (cb: { onGpsFix: (lat: number, lng: number, m?: unknown) => void }) => { (sensors as any).onFix = cb.onGpsFix; }),
    stop: jest.fn(async () => undefined),
    popImuSample: jest.fn(() => ({ accelForward: 0, headingRate: 0 })),
  };
  const publisher = { publish: jest.fn() };
  const hlc = { now: () => '0:0', toState: () => ({}) } as any;
  const svc = new TrackingService({ ekf: ekf as any, sensors: sensors as any, publisher: publisher as any, hlc, ...opts });
  return { svc, sensors, predict, update };
}

describe('tracking escape hatches', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('realDt OFF uses the nominal tick interval, ON uses the real elapsed time', async () => {
    for (const [realDt, expected] of [[true, 2], [false, 1]] as const) {
      const { svc, sensors, predict } = make({ realDt });
      await svc.start(false);
      (sensors as any).onFix(18.52, 73.85, { accuracyM: 5, speedMps: 10, headingDeg: 0 });
      jest.advanceTimersByTime(1000);
      predict.mockClear();
      jest.setSystemTime(Date.now() + 3000);
      jest.advanceTimersByTime(1000); // 4 s since the last tick
      expect(predict).toHaveBeenCalled();
      expect(predict.mock.calls[0][0]).toBe(expected);
      await svc.stop();
    }
  });

  it('cleanInput OFF fuses a 50 m fix that would otherwise be dropped', async () => {
    for (const [cleanInput, fused] of [[true, false], [false, true]] as const) {
      const { svc, sensors, update } = make({ cleanInput });
      await svc.start(false);
      const onFix = (sensors as any).onFix;
      onFix(18.52, 73.85, { accuracyM: 5, speedMps: 10, headingDeg: 0 });
      update.mockClear();
      onFix(18.5201, 73.85, { accuracyM: 50, speedMps: 10, headingDeg: 0 });
      expect(update).toHaveBeenCalledTimes(fused ? 1 : 0);
      await svc.stop();
    }
  });

  it('headingQ4 OFF restores the (1 deg)^2 heading process noise', () => {
    const run = (headingQ4: boolean) => {
      const ekf = new Ekf({ lat: 18.52, lng: 73.85, speed: 10, headingQ4 });
      const before = ekf.P[15];
      ekf.predict(1, 0, 0);
      return ekf.P[15] - before;
    };
    const on = run(true);
    const off = run(false);
    expect(off).toBeGreaterThan(0);
    expect(on - off).toBeGreaterThan(2.9); // exactly the Q[15] 4 vs 1 difference
  });

  it('vehicleModel OFF restores the flat (speed-independent) Q', () => {
    const growth = (vehicleModel: boolean) => {
      const ekf = new Ekf({ lat: 18.52, lng: 73.85, speed: 15, vehicleModel });
      const before = ekf.P[10];
      ekf.predict(1, 0, 0);
      return ekf.P[10] - before;
    };
    // At 15 m/s the model scales speed/heading Q by 2x; OFF must not.
    expect(growth(true) / growth(false)).toBeCloseTo(2, 1);
  });

  it('spoofGate OFF flags a 20 m offset on NIS alone; ON requires physical implausibility', () => {
    const flagsAfter = (spoofGate: boolean) => {
      const ekf = new Ekf({ lat: 18.52, lng: 73.85, spoofGate });
      for (let i = 0; i < 5; i += 1) ekf.update(18.52, 73.85, 1); // converge the covariance
      // A steady 20 m offset with a 1 m accuracy claim: statistically impossible
      // (NIS 26-37 > 5.99) but physically plausible (< max(30 m, ...)), which is
      // exactly the line the gate draws.
      for (let i = 0; i < 8; i += 1) ekf.update(18.52 + 20 * M_LAT, 73.85, 1);
      return ekf.spoofFlag;
    };
    expect(flagsAfter(false)).toBe(true);
    expect(flagsAfter(true)).toBe(false);
  });
});
