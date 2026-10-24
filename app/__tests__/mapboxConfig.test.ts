import { validateMapboxToken } from '../src/services/mapboxConfig';

describe('validateMapboxToken', () => {
  it('accepts the two-dot public token shape and rejects empty/missing/malformed', () => {
    expect(validateMapboxToken('pk.synthetic_mapbox_public_format_checks.ProductPLKSAZG2xqQvoYWLa')).toBe(true);
    expect(validateMapboxToken(undefined)).toBe(false);
    expect(validateMapboxToken('')).toBe(false);
    expect(validateMapboxToken('sk.private-shaped-token-xxxxxxxxxxxx')).toBe(false);
    expect(validateMapboxToken('pk.abc')).toBe(false);
  });
});
