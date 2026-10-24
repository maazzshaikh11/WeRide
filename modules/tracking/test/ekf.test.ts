import { Ekf } from '../src/ekf';
import { SpoofDetector } from '../src/spoofDetector';

describe('EKF', () => {
  test('initializes with given state', () => {
    const ekf = new Ekf({ lat: 12.34, lng: 56.78 });
    expect(ekf.lat).toBe(12.34);
    expect(ekf.lng).toBe(56.78);
    expect(ekf.spoofFlag).toBe(false);
  });

  test('NIS chi-squared sanity: mean stays bounded over normal ticks', () => {
    const ekf = new Ekf({ lat: 0, lng: 0 });
    const nisValues: number[] = [];
    for (let i = 0; i < 1000; i++) {
      const noise = (i % 7 - 3) * 0.000001;
      nisValues.push(ekf.update(ekf.lat + noise, ekf.lng + noise));
    }
    const mean = nisValues.reduce((a, b) => a + b, 0) / nisValues.length;
    // chi-squared(2) has mean 2; allow wide tolerance since this is simplified
    expect(mean).toBeLessThan(50);
  });

  test('spoof injection detected: teleport 1km flips flag', () => {
    const ekf = new Ekf({ lat: 0, lng: 0 });
    for (let i = 0; i < 10; i++) ekf.update(ekf.lat + 0.000001, ekf.lng + 0.000001);
    expect(ekf.spoofFlag).toBe(false);
    // Spoof: teleport ~1km (0.01 degrees ≈ 1.1km)
    for (let i = 0; i < 5; i++) ekf.update(ekf.lat + 0.01, ekf.lng + 0.01);
    expect(ekf.spoofFlag).toBe(true);
  });

  test('spoof recovery: flag clears after low-NIS ticks', () => {
    const ekf = new Ekf({ lat: 0, lng: 0, spoofRecoveryTicks: 3 });
    for (let i = 0; i < 5; i++) ekf.update(ekf.lat + 0.05, ekf.lng + 0.05);
    expect(ekf.spoofFlag).toBe(true);
    for (let i = 0; i < 10; i++) ekf.update(ekf.lat, ekf.lng);
    expect(ekf.spoofFlag).toBe(false);
  });

  test('serializes and deserializes state exactly', () => {
    const original = new Ekf({ lat: 10, lng: 20 });
    original.speed = 15;
    original.heading = 90;
    original.P = new Array(16).fill(0.5);
    original.nisScore = 3.14;
    // force flag
    for (let i = 0; i < 5; i++) original.update(100, 100);
    expect(original.spoofFlag).toBe(true);

    const state = original.toState();
    expect(state.lat).toBe(original.lat);
    expect(state.spoofFlag).toBe(true);

    const restored = Ekf.fromState(state);
    expect(restored.lat).toBe(state.lat);
    expect(restored.lng).toBe(state.lng);
    expect(restored.speed).toBe(state.speed);
    expect(restored.heading).toBe(state.heading);
    expect(restored.P).toEqual(state.p);
    expect(restored.nisScore).toBe(state.nisScore);
    expect(restored.spoofFlag).toBe(true);
  });
});

describe('EKF cold-start initialize (device-found divergence fix)', () => {
  test('updating a (0,0) filter with the first real fix produces a huge NIS (the bug)', () => {
    // Regression reproduction of the on-device failure: a filter cold-started at
    // the (0,0) sentinel sees the first Pune/Mumbai fix (~19°, 72°) as a
    // colossal innovation. This is the trigger for the divergence seen on device
    // (speed/heading/NIS blow-up over the following ticks).
    const ekf = new Ekf({ lat: 0, lng: 0 });
    ekf.predict(1.0, 0, 0);
    const nis = ekf.update(19.1, 72.86);
    expect(nis).toBeGreaterThan(1e6);
  });

  test('initialize at the first fix keeps subsequent updates small and spoof-free', () => {
    const ekf = new Ekf({ lat: 0, lng: 0 });
    ekf.initialize(19.1, 72.86, 45);
    expect(ekf.lat).toBe(19.1);
    expect(ekf.lng).toBe(72.86);
    expect(ekf.heading).toBe(45);
    expect(ekf.spoofFlag).toBe(false);
    expect(ekf.nisScore).toBe(0);

    // Normal riding: small per-tick movement, no spoof, bounded NIS.
    let maxNis = 0;
    for (let i = 0; i < 20; i++) {
      ekf.predict(1.0, 0, 0);
      const nis = ekf.update(ekf.lat + 0.0001, ekf.lng + 0.0001);
      maxNis = Math.max(maxNis, nis);
    }
    expect(maxNis).toBeLessThan(100);
    expect(ekf.spoofFlag).toBe(false);
    expect(ekf.speed).toBeLessThan(50);
  });

  test('initialize normalises heading into [0, 360) and clears a prior flag', () => {
    const ekf = new Ekf({ lat: 0, lng: 0 });
    for (let i = 0; i < 5; i++) ekf.update(1, 1); // force spoof flag
    expect(ekf.spoofFlag).toBe(true);

    ekf.initialize(10, 20, -90);
    expect(ekf.heading).toBe(270);
    expect(ekf.spoofFlag).toBe(false);
    expect(ekf.P.every((v) => Number.isFinite(v))).toBe(true);
  });
});

describe('EKF rides a real track (device-found fusion bugs)', () => {
  /** A straight 8 m/s track north, one fix per second, 10 m accuracy. */
  function ride(ekf: Ekf, seconds: number, mps: number, accuracyM = 10, aided = true): void {
    let lat = ekf.lat;
    for (let t = 0; t < seconds; t++) {
      lat += mps / Ekf.METERS_PER_DEGREE_LAT;
      if (aided) ekf.updateSpeed(mps, 0.5);
      ekf.update(lat, ekf.lng, accuracyM);
    }
  }

  test('the speed state converges to the ridden speed instead of staying 0', () => {
    // The device published speed_mps = 0 for a whole ride: with a diagonal
    // initial covariance the speed row of the Kalman gain is exactly the
    // position/speed cross-covariance, which is 0, so the speed is never
    // corrected from the track and stays at its dead-reckoned value.
    const ekf = new Ekf({ lat: 19.0, lng: 72.0 });
    ekf.initialize(19.0, 72.0, 0);

    ride(ekf, 60, 8);

    expect(ekf.speed).toBeGreaterThan(5);
    expect(ekf.speed).toBeLessThan(11);
  });

  test('even without speed aiding the track corrects the speed (it used to stay 0)', () => {
    const ekf = new Ekf({ lat: 19.0, lng: 72.0 });
    ekf.initialize(19.0, 72.0, 0);

    ride(ekf, 60, 8, 10, false);

    expect(ekf.speed).toBeGreaterThan(0.5);
  });

  test('even riding east, without speed aiding, the track corrects the speed', () => {
    // The position/speed correlation was only seeded for the lat (north) axis
    // and the position/heading one only for the lng (east) axis, so an
    // eastbound ride with no Doppler aid left the speed uncorrected at 0.
    const ekf = new Ekf({ lat: 19.0, lng: 72.0 });
    ekf.initialize(19.0, 72.0, 90);
    let lng = ekf.lng;
    for (let t = 0; t < 60; t++) {
      lng += 8 / Ekf.METERS_PER_DEGREE_LAT;
      ekf.update(ekf.lat, lng, 10); // no speed aiding anywhere
    }
    expect(ekf.speed).toBeGreaterThan(0.5);
    // The extra coupling must not drag the heading off east: a constant-rho
    // seed on a due-east track drifts it to ~154 deg.
    const heading = ((ekf.heading % 360) + 360) % 360;
    expect(heading).toBeGreaterThan(45);
    expect(heading).toBeLessThan(135);
  });

  test('the heading state converges to the direction of travel', () => {
    const ekf = new Ekf({ lat: 19.0, lng: 72.0 });
    ekf.initialize(19.0, 72.0, 0);

    ride(ekf, 60, 8);

    // Heading is degrees clockwise from north; the track runs north.
    const heading = ((ekf.heading % 360) + 360) % 360;
    expect(heading).toBeLessThan(45);
  });

  test('the heading stays normalised inside [0, 360) after updates', () => {
    const ekf = new Ekf({ lat: 19.0, lng: 72.0 });
    ekf.initialize(19.0, 72.0, 350);

    for (let i = 0; i < 40; i++) {
      ekf.predict(1.0, 0, 30); // a fast right turn drives the heading past 360
      ekf.update(ekf.lat + 0.00001, ekf.lng, 10);
    }

    expect(ekf.heading).toBeGreaterThanOrEqual(0);
    expect(ekf.heading).toBeLessThan(360);
  });

  test('a fix with a poor reported accuracy is not treated as a spoof', () => {
    // A network (cell/wifi) fix can be a kilometre off but reports that
    // accuracy. Judging it against a 10 m measurement noise made every such
    // fix look like a spoof, which latched the detector and froze the filter.
    const ekf = new Ekf({ lat: 19.0, lng: 72.0 });
    ekf.initialize(19.0, 72.0, 0);

    for (let i = 0; i < 5; i++) {
      ekf.update(19.01, 72.01, 2000);
    }

    expect(ekf.spoofFlag).toBe(false);
  });

  test('a genuinely wild but precise fix is still flagged as a spoof', () => {
    // The anti-spoof contract must survive the looser measurement noise.
    const ekf = new Ekf({ lat: 19.0, lng: 72.0 });
    ekf.initialize(19.0, 72.0, 0);

    for (let i = 0; i < 5; i++) {
      ekf.update(19.02, 72.02, 5); // 2.2 km away, claimed to be 5 m accurate
    }

    expect(ekf.spoofFlag).toBe(true);
  });
});

describe('SpoofDetector', () => {
  test('triggers after N consecutive above-threshold', () => {
    const d = new SpoofDetector({ threshold: 5.0, triggerTicks: 3 });
    expect(d.update(6.0)).toBe(false);
    expect(d.update(6.0)).toBe(false);
    expect(d.update(6.0)).toBe(true);
  });

  test('resets above count on below-threshold', () => {
    const d = new SpoofDetector({ threshold: 5.0, triggerTicks: 3 });
    d.update(6.0);
    d.update(6.0);
    d.update(1.0); // reset
    expect(d.update(6.0)).toBe(false);
  });

  test('recovers after M consecutive below-threshold', () => {
    const d = new SpoofDetector({ threshold: 5.0, triggerTicks: 1, recoveryTicks: 3 });
    d.update(10.0); // trigger
    expect(d.isFlagged).toBe(true);
    expect(d.update(1.0)).toBe(true); // still flagged
    expect(d.update(1.0)).toBe(true); // still flagged
    expect(d.update(1.0)).toBe(false); // recovered
  });
});
