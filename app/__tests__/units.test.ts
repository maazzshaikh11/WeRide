/**
 * Unit formatting tests, incl. the implausible-speed guard.
 */
import { formatKm, formatSpeedKmh, isPlausibleSpeedKmh } from '../src/utils/units';

describe('isPlausibleSpeedKmh', () => {
  it('accepts normal road speeds', () => {
    expect(isPlausibleSpeedKmh(0)).toBe(true);
    expect(isPlausibleSpeedKmh(38)).toBe(true);
    expect(isPlausibleSpeedKmh(299)).toBe(true);
  });

  it('rejects corrupt fixes', () => {
    expect(isPlausibleSpeedKmh(96783)).toBe(false);
    expect(isPlausibleSpeedKmh(-5)).toBe(false);
    expect(isPlausibleSpeedKmh(NaN)).toBe(false);
    expect(isPlausibleSpeedKmh(null)).toBe(false);
    expect(isPlausibleSpeedKmh(undefined)).toBe(false);
  });
});

describe('formatSpeedKmh', () => {
  it('formats plausible speeds', () => {
    expect(formatSpeedKmh(38.4, 'km')).toBe('38 km/h');
    expect(formatSpeedKmh(38.4, 'mi')).toBe('24 mph');
  });

  it('shows a dash for corrupt fixes instead of absurd numbers', () => {
    expect(formatSpeedKmh(96783, 'km')).toBe('—');
    expect(formatSpeedKmh(-1, 'km')).toBe('—');
  });
});

describe('formatKm', () => {
  it('formats distances and dashes missing values', () => {
    expect(formatKm(12.34, 'km')).toBe('12.3 km');
    expect(formatKm(null, 'km')).toBe('—');
  });
});
