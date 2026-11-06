/**
 * M2.6b-1: the predict step integrates over the real elapsed time, clamped.
 */
// permissions.ts pulls a native module that has no node implementation here.
jest.mock('../src/permissions', () => ({ requestLocationPermission: jest.fn(async () => true) }));

import { TrackingService } from '../src/trackingService';

function make() {
  const predict = jest.fn();
  const ekf = { lat: 18.52, lng: 73.85, speed: 0, heading: 0, nisScore: 0, accuracyM: 5, spoofFlag: false, P: new Array(16).fill(0), toState: () => ({ lat: 18.52, lng: 73.85, speed: 0, heading: 0, p: new Array(16).fill(0), spoofFlag: false, nisScore: 0 }), predict, update: jest.fn(), updateSpeed: jest.fn(), initialize: jest.fn(), reacquire: jest.fn(), get Q() { return []; }, get R() { return []; } };
  const sensors = { start: jest.fn(async (cb: { onGpsFix: (lat: number, lng: number, m?: unknown) => void }) => { (sensors as any).onFix = cb.onGpsFix; }), stop: jest.fn(async () => undefined), popImuSample: jest.fn(() => ({ accelForward: 0, headingRate: 0 })) };
  const publisher = { publish: jest.fn() };
  const hlc = { now: () => '0:0', toState: () => ({}) } as any;
  const svc = new TrackingService({ ekf: ekf as any, sensors: sensors as any, publisher: publisher as any, hlc });
  return { svc, ekf, sensors, predict };
}

describe('tick dt (M2.6b-1)', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('uses the real gap between ticks, clamped to 0.2..2.0 s', async () => {
    const { svc, sensors, predict } = make();
    await svc.start(false);
    (sensors as any).onFix(18.52, 73.85, { accuracyM: 5, speedMps: 12, headingDeg: 0 });
    jest.advanceTimersByTime(1000);
    expect(predict).toHaveBeenCalled();
    expect(predict.mock.calls[0][0]).toBeCloseTo(1, 1);

    predict.mockClear();
    // A late tick (Android can throttle to ~20 s): the clamp caps the step at 2 s.
    (svc as any)._lastTickAt = Date.now() - 5000;
    (svc as any)._onTick();
    expect(predict.mock.calls[0][0]).toBe(2);

    predict.mockClear();
    (svc as any)._lastTickAt = Date.now() - 50; // absurdly fast: floor at 0.2 s
    (svc as any)._onTick();
    expect(predict.mock.calls[0][0]).toBe(0.2);
    await svc.stop();
  });
});

describe('speed gain consistency (C1-F)', () => {
  it('never collapses the speed variance and still converges on a noisy Doppler', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { Ekf } = require('../src/ekf') as typeof import('../src/ekf');
    const ekf = new Ekf({ lat: 18.52, lng: 73.85 });
    const sigma = 0.5;
    let v = 0;
    for (let i = 0; i < 40; i += 1) {
      v = Math.min(15, v + 0.5);
      const noisy = v + (i % 2 === 0 ? 0.4 : -0.4) * sigma;
      ekf.updateSpeed(noisy, sigma);
    }
    expect(Math.abs(ekf.speed - 15)).toBeLessThan(1);
    // Posterior variance stays bounded below by sigma^2/2 — no fake certainty.
    expect(ekf.P[10]).toBeGreaterThanOrEqual(sigma * sigma * 0.4);
  });
});
