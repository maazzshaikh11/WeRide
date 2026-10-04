/**
 * Live-hazard freshness tests: the Live hazard card only fires for hazards
 * created after going live — never pre-existing clusters.
 */
import { hlcPhysicalMs, isLiveHazard } from '../src/utils/hazardFreshness';

describe('hlcPhysicalMs', () => {
  it('parses the physical part of an HLC timestamp', () => {
    expect(hlcPhysicalMs('1720000000000:3')).toBe(1720000000000);
  });

  it('returns null for missing or malformed stamps', () => {
    expect(hlcPhysicalMs(undefined)).toBeNull();
    expect(hlcPhysicalMs('')).toBeNull();
    expect(hlcPhysicalMs('abc:1')).toBeNull();
  });
});

describe('isLiveHazard', () => {
  const liveSince = 1720000000000;

  it('accepts hazards created after going live', () => {
    expect(isLiveHazard(`${liveSince + 5000}:0`, liveSince)).toBe(true);
  });

  it('rejects pre-existing clusters from before the session', () => {
    expect(isLiveHazard(`${liveSince - 60000}:0`, liveSince)).toBe(false);
  });

  it('fails open on unparseable stamps', () => {
    expect(isLiveHazard(undefined, liveSince)).toBe(true);
  });
});
