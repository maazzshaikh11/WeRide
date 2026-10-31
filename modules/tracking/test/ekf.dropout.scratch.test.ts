/**
 * QA scratch test (A-02): GPS dropout -> dead reckoning -> reacquisition.
 *
 * Reports the existing coverage gap: no other test simulates a multi-second
 * GPS blackout end-to-end. This harness rides straight at 40 km/h with
 * Doppler speed aiding, then drops GPS for 60 s (the service keeps ticking
 * predict() from IMU — sensorStream only calls onGpsFix when the platform
 * supplies fixes, and Doppler speed rides on the fix, so none is fed here),
 * measures drift against truth, then reacquires the way
 * TrackingService does when FixConsensus.isFilterDrifted() (>50 m) and
 * asserts the snap-back budget: no jump > 100 m between the last
 * dead-reckoned output and the reacquired output.
 */
import { Ekf } from '../src/ekf';

const METERS_PER_DEG_LAT = 111320;
const MPS = 40 / 3.6; // 40 km/h straight north

function distanceMeters(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const dNorth = (b.lat - a.lat) * METERS_PER_DEG_LAT;
  const dEast = (b.lng - a.lng) * METERS_PER_DEG_LAT * Math.cos((a.lat * Math.PI) / 180);
  return Math.hypot(dNorth, dEast);
}

describe('EKF GPS dropout -> dead reckoning (A-02)', () => {
  test('60 s dropout: drift measured, speed retained, snap-back <= 100 m', () => {
    const ekf = new Ekf({ lat: 19.0, lng: 72.0 });
    ekf.initialize(19.0, 72.0, 0); // heading north

    // 30 s of normal riding to converge speed/heading.
    for (let t = 1; t <= 30; t++) {
      const trueLat = 19.0 + (MPS * t) / METERS_PER_DEG_LAT;
      if (t === 1) ekf.initialize(trueLat, 72.0, 0, 10);
      else {
        ekf.predict(1.0, 0, 0);
        ekf.updateSpeed(MPS, 0.5);
        ekf.update(trueLat, 72.0, 10);
      }
    }

    // --- 60 s GPS dropout: the service keeps predicting from IMU only ---
    // (steady cruising: zero accel, zero turn rate — no speed aiding exists
    // without fixes, exactly as Doppler rides on the fix in the real stack).
    const truthAtDropoutStart = 19.0 + (MPS * 30) / METERS_PER_DEG_LAT;
    const drPositions: { lat: number; lng: number }[] = [];
    for (let s = 1; s <= 60; s++) {
      ekf.predict(1.0, 0, 0);
      drPositions.push({ lat: ekf.lat, lng: ekf.lng });
    }

    // True rider position after the 60 s blackout.
    const truthLat = truthAtDropoutStart + (MPS * 60) / METERS_PER_DEG_LAT;
    const driftM = distanceMeters(drPositions[drPositions.length - 1], { lat: truthLat, lng: 72.0 });

    // Snap-back: the service re-seeds the filter at the reacquired fix.
    const lastDrPos = drPositions[drPositions.length - 1];
    const speedBefore = ekf.speed;
    ekf.reacquire(truthLat, 72.0, 0, 8);
    const snapBackM = distanceMeters(lastDrPos, { lat: ekf.lat, lng: ekf.lng });

    // eslint-disable-next-line no-console
    console.log(`[A-02] 60 s dropout @ 40 km/h: dead-reckoning drift = ${driftM.toFixed(2)} m`);
    // eslint-disable-next-line no-console
    console.log(
      `[A-02] reacquire: snap-back jump = ${snapBackM.toFixed(2)} m (budget 100 m); ` +
      `speed retained ${speedBefore.toFixed(2)} -> ${ekf.speed.toFixed(2)} m/s`
    );

    // The re-seed must land exactly at the reacquired fix...
    expect(ekf.lat).toBeCloseTo(truthLat, 10);
    // ...must not have thrown away the estimated speed (ekf.ts reacquire doc),
    expect(ekf.speed).toBeGreaterThan(0.5 * MPS);
    // ...and the output-hop on reacquisition is bounded by the drift itself.
    expect(snapBackM).toBeCloseTo(driftM, 6);
    expect(snapBackM).toBeLessThanOrEqual(100);
  });
});
