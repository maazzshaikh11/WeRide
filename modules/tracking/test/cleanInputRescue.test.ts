/** Item 1: a hopeless-fix streak must never freeze the puck. */
jest.mock('../src/permissions', () => ({ requestLocationPermission: jest.fn(async () => true) }));

import { TrackingService } from '../src/trackingService';

function make(maxPredictionAgeMs?: number) {
  const update = jest.fn();
  const ekf = {
    lat: 18.52, lng: 73.85, speed: 10, heading: 0, nisScore: 0, accuracyM: 5, spoofFlag: false,
    P: new Array(16).fill(0),
    toState: () => ({ lat: 18.52, lng: 73.85, speed: 10, heading: 0, p: new Array(16).fill(0), spoofFlag: false, nisScore: 0 }),
    predict: jest.fn(), update, updateSpeed: jest.fn(), initialize: jest.fn(), reacquire: jest.fn(),
  };
  const sensors = {
    start: jest.fn(async (cb: { onGpsFix: (lat: number, lng: number, m?: unknown) => void }) => { (sensors as any).onFix = cb.onGpsFix; }),
    stop: jest.fn(async () => undefined),
    popImuSample: jest.fn(() => ({ accelForward: 0, headingRate: 0 })),
  };
  const publisher = { publish: jest.fn() };
  const hlc = { now: () => '0:0', toState: () => ({}) } as any;
  const svc = new TrackingService({ maxPredictionAgeMs, ekf: ekf as any, sensors: sensors as any, publisher: publisher as any, hlc });
  return { svc, sensors, update, publisher };
}

describe('cleanInput rescue (item 1)', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('stops publishing predictions after GPS loss and resumes on a fresh fix', async () => {
    const { svc, sensors, publisher } = make(3000);
    await svc.start(false);
    const fix = (timestampMs: number) => (sensors as any).onFix(18.52, 73.85, { timestampMs, accuracyM: 6 });
    const start = Date.now();
    fix(start);
    jest.advanceTimersByTime(3000);
    expect(publisher.publish).toHaveBeenCalledTimes(3);
    jest.advanceTimersByTime(5000);
    fix(start);
    fix(Date.now() + 60000);
    jest.advanceTimersByTime(1000);
    expect(publisher.publish).toHaveBeenCalledTimes(3);
    fix(Date.now());
    jest.advanceTimersByTime(1000);
    expect(publisher.publish).toHaveBeenCalledTimes(4);
    await svc.stop();
  });

  it('after 5 s without an accepted fix, fuses the best recent one with inflated R and sets gpsWeak', async () => {
    const { svc, sensors, update } = make();
    await svc.start(false);
    const onFix = (sensors as any).onFix;
    onFix(18.52, 73.85, { accuracyM: 5, speedMps: 10, headingDeg: 0 });
    update.mockClear();

    for (let s = 1; s <= 4; s += 1) {
      jest.advanceTimersByTime(1000);
      onFix(18.52, 73.85, { accuracyM: 55, speedMps: 10, headingDeg: 0 });
      expect(update).not.toHaveBeenCalled(); // still dropped
      expect(svc.gpsWeak).toBe(false);
    }
    jest.advanceTimersByTime(1000);
    onFix(18.52, 73.85, { accuracyM: 55, speedMps: 10, headingDeg: 0 });
    expect(update).toHaveBeenCalledTimes(1);
    expect(svc.gpsWeak).toBe(true);
    // Inflated R: never less than 30 m, doubled.
    const accuracy = update.mock.calls[0][2] as number;
    expect(accuracy).toBeGreaterThanOrEqual(60);

    // The streak continues: each subsequent hopeless fix is still fused.
    jest.advanceTimersByTime(1000);
    onFix(18.52, 73.85, { accuracyM: 55, speedMps: 10, headingDeg: 0 });
    expect(update).toHaveBeenCalledTimes(2);

    // A good fix ends the weak state.
    jest.advanceTimersByTime(1000);
    onFix(18.52, 73.85, { accuracyM: 6, speedMps: 10, headingDeg: 0 });
    expect(svc.gpsWeak).toBe(false);
    await svc.stop();
  });

  it('keeps dropping hopeless fixes before the 5 s timer (no early rescue)', async () => {
    const { svc, sensors, update } = make();
    await svc.start(false);
    const onFix = (sensors as any).onFix;
    onFix(18.52, 73.85, { accuracyM: 5, speedMps: 10, headingDeg: 0 });
    update.mockClear();
    jest.advanceTimersByTime(4000);
    onFix(18.52, 73.85, { accuracyM: 55, speedMps: 10, headingDeg: 0 });
    expect(update).not.toHaveBeenCalled();
    expect(svc.gpsWeak).toBe(false);
    await svc.stop();
  });
});
