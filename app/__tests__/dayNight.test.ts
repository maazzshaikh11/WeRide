/** Auto day/night: local sunrise/sunset (no network) and the style-mode resolver. */
import { getMapStyleMode, resolveMapScheme, setMapStyleMode } from '../src/services/mapScheme';
import { isDaylight, sunTimes } from '../src/utils/sunTimes';

describe('sun times', () => {
  it('Pune equinox: sunrise ~06:40, sunset ~18:45 IST (±15 min)', () => {
    const t = sunTimes(new Date('2026-03-20T12:00:00+05:30'), 18.52, 73.85)!;
    expect(t).toBeTruthy();
    const fmt = (d: Date) => d.toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' });
    expect(fmt(t.sunrise)).toMatch(/^06:[2-5]\d$/);
    expect(fmt(t.sunset)).toMatch(/^18:[3-5]\d$/);
  });

  it('daylight is true at noon and false at midnight', () => {
    expect(isDaylight(new Date('2026-03-20T12:00:00+05:30'), 18.52, 73.85)).toBe(true);
    expect(isDaylight(new Date('2026-03-20T00:30:00+05:30'), 18.52, 73.85)).toBe(false);
  });

  it('no position or a polar day is treated as day', () => {
    expect(isDaylight(new Date(), null, null)).toBe(true);
    expect(isDaylight(new Date('2026-06-21T12:00:00Z'), 78.2, 15.6)).toBe(true);
    expect(sunTimes(new Date('2026-06-21T12:00:00Z'), 78.2, 15.6)).toBeNull();
  });
});

describe('map style mode', () => {
  afterEach(() => setMapStyleMode('theme'));

  it('defaults to the app theme and persists a choice', () => {
    expect(getMapStyleMode()).toBe('theme');
    setMapStyleMode('auto');
    expect(getMapStyleMode()).toBe('auto');
  });

  it('resolves light/dark/auto/theme', () => {
    const noon = new Date('2026-03-20T12:00:00+05:30');
    const night = new Date('2026-03-20T23:00:00+05:30');
    const pos = { lat: 18.52, lng: 73.85 };
    expect(resolveMapScheme('light', 'dark', night, pos)).toBe('light');
    expect(resolveMapScheme('dark', 'light', noon, pos)).toBe('dark');
    expect(resolveMapScheme('theme', 'dark', noon, pos)).toBe('dark');
    expect(resolveMapScheme('auto', 'dark', noon, pos)).toBe('light');
    expect(resolveMapScheme('auto', 'light', night, pos)).toBe('dark');
    // No position in auto: never guess night.
    expect(resolveMapScheme('auto', 'dark', night, null)).toBe('dark');
  });
});
