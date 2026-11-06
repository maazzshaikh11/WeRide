/**
 * M2.2 motionTrack: predictive linear chase. Gate shapes G4/G9/G10.
 */
import { MotionTrack } from '../src/screens/map/nav/motionTrack';
import { T } from '../src/screens/map/mapTuning';

const O = { lat: 18.52, lng: 73.85 };
const M_LAT = 1 / 111_320;
const at = (m: number) => ({ lat: O.lat + m * M_LAT, lng: O.lng });

describe('MotionTrack', () => {
  it('first sample shows the true position (no slide-in)', () => {
    const t = new MotionTrack();
    t.sample({ ...at(0), speed: 12, heading: 0 }, 0);
    expect(t.at(0)).toEqual(at(0));
  });

  it('moves at constant velocity from where it is, never jumping', () => {
    const t = new MotionTrack();
    t.sample({ ...at(0), speed: 12, heading: 0 }, 0);
    t.sample({ ...at(12), speed: 12, heading: 0 }, 1000);
    const half = t.at(1500);
    expect(half.lat).toBeGreaterThan(at(0).lat);
    expect(half.lat).toBeLessThan(at(12).lat + 0.0002);
    // Halfway through the interval the point is halfway to the predicted target.
    const targetM = 12 + Math.min(12 * 1 * T.PRED_FACTOR, T.CREW_PRED_MAX_M);
    expect(Math.abs((half.lat - at(0).lat) * 111_320 - targetM / 2)).toBeLessThan(1.5);
  });

  it('reaches its target exactly at the end of the interval', () => {
    const t = new MotionTrack();
    t.sample({ ...at(0), speed: 12, heading: 0 }, 0);
    t.sample({ ...at(12), speed: 12, heading: 0 }, 1000);
    const end = t.at(2000);
    // Target = position + speed*dt*PRED_FACTOR, capped.
    const predictedM = Math.min(12 * 1 * T.PRED_FACTOR, T.CREW_PRED_MAX_M);
    expect(Math.abs((end.lat - at(12).lat) * 111_320 - predictedM)).toBeLessThan(0.5);
    expect(t.moving(2000)).toBe(false);
  });

  it('snaps on a reconnect jump over CREW_RECONNECT_SNAP_M', () => {
    const t = new MotionTrack();
    t.sample({ ...at(0), speed: 12, heading: 0 }, 0);
    t.sample({ ...at(12), speed: 12, heading: 0 }, 1000);
    t.sample({ ...at(400), speed: 12, heading: 0 }, 2000);
    expect(t.at(2000)).toEqual(at(400));
  });

  it('eases a CREW_SNAP_M jump over 300 ms instead of a 1 s glide', () => {
    const t = new MotionTrack();
    t.sample({ ...at(0), speed: 0, heading: 0 }, 0);
    const jumped = at(T.CREW_SNAP_M + 10);
    t.sample({ ...jumped, speed: 0, heading: 0 }, 1000);
    // Halfway through the 300 ms ease the point is between the two.
    const mid = t.at(1150);
    const start = at(0);
    expect(mid.lat).toBeGreaterThan(start.lat);
    expect(mid.lat).toBeLessThan(jumped.lat);
    expect(t.at(1301)).toEqual(jumped);
  });

  it('never moves backwards while the samples advance', () => {
    const t = new MotionTrack();
    let prev = -Infinity;
    for (let i = 0; i < 20; i += 1) {
      t.sample({ ...at(i * 12), speed: 12, heading: 0 }, i * 1000);
      const p = t.at(i * 1000 + 500);
      expect(p.lat * 111_320).toBeGreaterThanOrEqual(prev);
      prev = p.lat * 111_320;
    }
  });

  it('a stationary rider stays put', () => {
    const t = new MotionTrack();
    t.sample({ ...at(0), speed: 0, heading: 0 }, 0);
    t.sample({ ...at(0), speed: 0, heading: 0 }, 1000);
    expect(t.at(1500)).toEqual(at(0));
    expect(t.moving(1500)).toBe(false);
  });
});
