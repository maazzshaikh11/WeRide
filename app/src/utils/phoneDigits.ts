/**
 * Phone digits for the +91 backend: strip non-digits, drop a leading trunk 0
 * or country-code 91, then keep the LAST 10 digits of anything longer (pasted
 * numbers may carry punctuation swallowed mid-string).
 */
export function normalizePhoneDigits(raw: string): string {
  let digits = raw.replace(/\D/g, '');
  if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  else if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2);
  if (digits.length > 10) digits = digits.slice(-10);
  return digits;
}
