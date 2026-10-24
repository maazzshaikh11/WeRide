import { normalizePhoneDigits } from '../src/utils/phoneDigits';

describe('normalizePhoneDigits', () => {
  it('passes through 10 digits untouched', () => {
    expect(normalizePhoneDigits('9876543210')).toBe('9876543210');
  });

  it('strips +91 country code from pasted numbers', () => {
    expect(normalizePhoneDigits('+91 98765 43210')).toBe('9876543210');
  });

  it('strips a bare 91 prefix', () => {
    expect(normalizePhoneDigits('91 9876543210')).toBe('9876543210');
  });

  it('strips a leading trunk 0', () => {
    expect(normalizePhoneDigits('09876543210')).toBe('9876543210');
  });

  it('falls back to the last 10 digits of anything longer', () => {
    expect(normalizePhoneDigits('98765 43210 9')).toBe('8765432109');
  });

  it('returns empty for non-digit input', () => {
    expect(normalizePhoneDigits('abc')).toBe('');
  });
});
