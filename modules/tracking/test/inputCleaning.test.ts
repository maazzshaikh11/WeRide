/** M2.6b-2: a hopeless or out-of-order fix is not a measurement. */
jest.mock('../src/permissions', () => ({ requestLocationPermission: jest.fn(async () => true) }));

import { TrackingService } from '../src/trackingService';

function make() {
  const update = jest.fn();
  const ekf = {
    lat: 18.52, lng: 73.85, speed: 0, heading: 0, nisScore: 0, accuracyM: 5, spoofFlag: false,
    P: new Array(16).fill(0),
    toState: () => ({ lat: 18.52, lng: 73.85, speed: 0, heading: 0, p: new Array(16).fill(0), spoofFlag: false, nisScore: 0 }),
    predict: jest.fn(), update, updateSpeed: jest.fn(), initialize: jest.fn(), reacquire: jest.fn(),
  };
  const sensors = {
    start: jest.fn(async (cb: { onGpsFix: (lat: number, lng: number, m?: unknown) => void }) => { (sensors as any).onFix = cb.onGpsFix; }),
    stop: jest.fn(async () => undefined),
    popImuSample: jest.fn(() => ({ accelForward: 0, headingRate: 0 })),
  };
  const publisher = { publish: jest.fn() };
  const hlc = { now: () => '0:0', toState: () => ({}) } as any;
  const svc = new TrackingService({ ekf: ekf as any, sensors: sensors as any, publisher: publisher as any, hlc });
  return { svc, sensors, update };
}

describe('input cleaning (M2.6b-2)', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('drops a fix worse than 35 m after the first one, keeps the first', async () => {
    const { svc, sensors, update } = make();
    await svc.start(false);
    const onFix = (sensors as any).onFix;
    onFix(18.52, 73.85, { accuracyM: 80, speedMps: 10, headingDeg: 0 }); // first fix is exempt
    expect(update).not.toHaveBeenCalled(); // first fix initialises, never updates
    update.mockClear();
    onFix(18.5201, 73.85, { accuracyM: 80, speedMps: 10, headingDeg: 0 });
    expect(update).not.toHaveBeenCalled(); // 80 m > 35 m → dropped
    onFix(18.5202, 73.85, { accuracyM: 8, speedMps: 10, headingDeg: 0 });
    expect(update).toHaveBeenCalled();
    await svc.stop();
  });

  it('rejects an out-of-order timestamp but accepts the same millisecond', async () => {
    const { svc, sensors, update } = make();
    await svc.start(false);
    const onFix = (sensors as any).onFix;
    onFix(18.52, 73.85, { accuracyM: 8, speedMps: 10, headingDeg: 0 });
    jest.advanceTimersByTime(1000);
    onFix(18.5201, 73.85, { accuracyM: 8, speedMps: 10, headingDeg: 0 });
    expect(update).toHaveBeenCalledTimes(1);
    update.mockClear();
    onFix(18.5202, 73.85, { accuracyM: 8, speedMps: 10, headingDeg: 0 }); // same ms
    expect(update).toHaveBeenCalledTimes(1);
    (svc as any)._lastFixStampMs = Date.now() + 1000; // a future stamp arrives
    onFix(18.5203, 73.85, { accuracyM: 8, speedMps: 10, headingDeg: 0 });
    expect(update).toHaveBeenCalledTimes(1); // the earlier one is now "old"
    await svc.stop();
  });

  it('rejects cached and out-of-order platform fixes before they reach the filter', async () => {
    const { svc, sensors, update } = make();
    await svc.start(false);
    const onFix = (sensors as any).onFix;
    const now = Date.now();
    onFix(18.52, 73.85, { accuracyM: 8, timestampMs: now });
    onFix(18.5201, 73.85, { accuracyM: 8, speedMps: 10, timestampMs: now - 31_000 });
    onFix(18.5201, 73.85, { accuracyM: 8, speedMps: 10, timestampMs: now - 1 });
    expect(update).not.toHaveBeenCalled();
    onFix(18.5201, 73.85, { accuracyM: 8, speedMps: 10, timestampMs: now });
    expect(update).toHaveBeenCalledTimes(1);
    await svc.stop();
  });
});
