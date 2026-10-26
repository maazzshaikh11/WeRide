import { formatDistanceM, sosDistanceLine } from '../src/screens/map/live/liveGeometry';

const PTS = { sos: { lat: 19.03421, lng: 73.01521 } };

describe('formatDistanceM', () => {
  it('metres below a kilometre', () => {
    expect(formatDistanceM(0)).toBe('0 m');
    expect(formatDistanceM(650)).toBe('650 m');
  });
  it('rounds metres up to the boundary at the km edge', () => {
    expect(formatDistanceM(999.6)).toBe('1000 m');
  });
  it('kilometres from 1 km up', () => {
    expect(formatDistanceM(1000)).toBe('1.0 km');
    expect(formatDistanceM(12345)).toBe('12.3 km');
  });
  it('rejects negative/garbage', () => {
    expect(formatDistanceM(-5)).toBe('');
  });
});

describe('sosDistanceLine', () => {
  it('null without an own fix', () => {
    expect(sosDistanceLine(null, PTS.sos)).toBeNull();
  });
  it('reads like a person, not coordinates', () => {
    // same two points the rider card fixtures use, ~1.4 km apart: lat +0.0125° ≈ 1.39 km
    const own = { lat: 19.03421, lng: 73.01521 };
    const sos = { lat: 19.0466, lng: 73.0160 };
    expect(sosDistanceLine(own, sos)).toMatch(/1\.3 km|1\.4 km/);
  });
});
