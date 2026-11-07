/** The ride thumbnail uses Ola Static Maps through our proxy, with the sketch as fallback. */
import { staticMapPath, staticMapUrl } from '../src/screens/garage/parts/TicketMap';

const P = [
  { lat: 19.15, lng: 72.83 },
  { lat: 19.16, lng: 72.84 },
  { lat: 19.17, lng: 72.85 },
];

describe('TicketMap static map', () => {
  it('encodes lng,lat pipe-separated and caps the point count', () => {
    expect(staticMapPath(P)).toBe('72.83000,19.15000|72.84000,19.16000|72.85000,19.17000');
    const many = Array.from({ length: 500 }, (_, i) => ({ lat: 19 + i * 1e-4, lng: 72 + i * 1e-4 }));
    const path = staticMapPath(many)!;
    expect(path.split('|').length).toBeLessThanOrEqual(51); // 50 + the final point
  });

  it('builds the proxy URL with size, style and start/end pins', () => {
    const url = staticMapUrl(P, 360, 158, 'dark')!;
    expect(url).toContain('/staticmap?');
    expect(url).toContain('w=360');
    expect(url).toContain('h=158');
    expect(url).toContain('style=dark');
    expect(url).toContain('%7Cgreen');
    expect(url).toContain('%7Cred');
  });

  it('returns null without a usable route', () => {
    expect(staticMapUrl([P[0]], 360, 158, 'light')).toBeNull();
    expect(staticMapPath([])).toBeNull();
  });
});
