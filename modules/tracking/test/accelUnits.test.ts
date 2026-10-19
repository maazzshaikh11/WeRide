import { accelUnitScale, STANDARD_GRAVITY } from '../src/accelUnits';

describe('accelUnitScale', () => {
  it('returns standard gravity for iOS (react-native-sensors reports g)', () => {
    expect(accelUnitScale('ios')).toBe(STANDARD_GRAVITY);
  });

  it('returns 1 for Android (already m/s²)', () => {
    expect(accelUnitScale('android')).toBe(1);
  });

  it('returns 1 for other/unknown platforms (safe m/s² default)', () => {
    expect(accelUnitScale('web')).toBe(1);
    expect(accelUnitScale('windows')).toBe(1);
    expect(accelUnitScale('')).toBe(1);
  });

  it('uses the same gravity constant as the attitude filter', () => {
    // attitude.ts uses G = 9.81 for its quasi-static test; the scale is 9.80665.
    // A 1 g reading must land within the filter's STATIC_TOLERANCE (1.2 m/s²).
    expect(Math.abs(accelUnitScale('ios') - 9.81)).toBeLessThan(1.2);
  });
});
