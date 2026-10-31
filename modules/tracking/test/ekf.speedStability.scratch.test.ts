/**
 * QA scratch test (A-01): EKF stability at 40 / 80 / 120 km/h.
 *
 * Reports an existing-test gap: no other test in test/ drives the EKF above
 * 28.8 km/h (8 m/s). This harness simulates straight-line riding through the
 * public EKF API exactly the way TrackingService drives it at 1 Hz:
 *   predict(1s, accel 0, headingRate 0) -> updateSpeed(Doppler) -> update(fix)
 * and asserts the pass criterion: no jump > 50 m between consecutive
 * published positions at any speed tier.
 */
import { Ekf } from '../src/ekf';

const METERS_PER_DEG_LAT = 111320;

function distanceMeters(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const dNorth = (b.lat - a.lat) * METERS_PER_DEG_LAT;
  const dEast = (b.lng - a.lng) * METERS_PER_DEG_LAT * Math.cos((a.lat * Math.PI) / 180);
  return Math.hypot(dNorth, dEast);
}

/** One second of the TrackingService loop at the given speed. */
function tick(ekf: Ekf, trueLat: number, mps: number): void {
  ekf.predict(1.0, 0, 0);
  ekf.updateSpeed(mps, 0.5); // Platform Doppler speed aid, as in TrackingService
  ekf.update(trueLat, ekf.lng, 10); // noiseless true fix, 10 m reported accuracy
}

describe('EKF stability across speed tiers (A-01)', () => {
  test.each([
    [40, 40 / 3.6],
    [80, 80 / 3.6],
    [120, 120 / 3.6],
    [140, 140 / 3.6], // extended: above the 120+ bar
  ])('straight-line %i km/h: consecutive-output jumps stay <= 50 m', (kmhLabel, mps) => {
    const ekf = new Ekf({ lat: 19.0, lng: 72.0 });
    ekf.initialize(19.0, 72.0, 0); // heading north

    let lastPos: { lat: number; lng: number } | null = null;
    let maxJump = 0;
    let maxJumpAtTick = -1;

    for (let t = 1; t <= 120; t++) {
      // CRITERION: skip the very first fix — it only positions the filter
      // (TrackingService feeds the first fix to initialize()), and the
      // (lastPos, first output) delta would be 0 anyway once we mirror that.
      const trueLat = 19.0 + (mps * t) / METERS_PER_DEG_LAT;
      if (t === 1) {
        ekf.initialize(trueLat, 72.0, 0, 10); // first fix cold-starts the filter
      } else {
        tick(ekf, trueLat, mps);
      }
      const pos = { lat: ekf.lat, lng: ekf.lng };
      if (lastPos) {
        const jump = distanceMeters(lastPos, pos);
        if (jump > maxJump) {
          maxJump = jump;
          maxJumpAtTick = t;
        }
      }
      lastPos = pos;
    }

    // eslint-disable-next-line no-console
    console.log(
      `[A-01] ${kmhLabel} km/h (${mps.toFixed(2)} m/s): max consecutive-output jump = ` +
      `${maxJump.toFixed(2)} m @ tick ${maxJumpAtTick} (budget 50 m)`
    );
    expect(maxJump).toBeLessThanOrEqual(50);
  });
});
