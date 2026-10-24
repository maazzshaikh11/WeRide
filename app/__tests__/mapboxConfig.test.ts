import { validateMapboxToken } from '../src/services/mapboxConfig';

describe('validateMapboxToken', () => {
  it('accepts a real-shaped public token and rejects empty/missing/malformed', () => {
    expect(validateMapboxToken('pk.eyJ1IjoiZXhhbXBsZWluc2hpZGVyaW5nIjoiMjt0IjoidGVzdCJ9')).toBe(true);
    expect(validateMapboxToken(undefined)).toBe(false);
    expect(validateMapboxToken('')).toBe(false);
    expect(validateMapboxToken('sk.private-shaped-token-xxxxxxxxxxxx')).toBe(false);
  });
});
