import { rideDelayLabel } from '../src/utils/crewRides';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

// now = today 09:00 (deterministic local clock)
const NOW = new Date(2026, 9, 25, 9, 0).getTime();
const at = (dayOffsetDays: number, hour: number) => {
  const d = new Date(2026, 9, 25, hour, 0);
  return d.getTime() + dayOffsetDays * DAY;
};

describe('rideDelayLabel', () => {
  it('a ride tonight is "Ride today", never "tomorrow"', () => {
    expect(rideDelayLabel({ start_time_ms: at(0, 18) }, NOW)).toBe('Ride today');
  });
  it('tomorrow morning within 24 h is "Ride tomorrow"', () => {
    expect(rideDelayLabel({ start_time_ms: at(1, 7) }, NOW)).toBe('Ride tomorrow');
  });
  it('beyond the 24 h window: nothing', () => {
    expect(rideDelayLabel({ start_time_ms: at(0, 9) + DAY + HOUR }, NOW)).toBe('');
  });
  it('no start time: nothing', () => {
    expect(rideDelayLabel(null, NOW)).toBe('');
    expect(rideDelayLabel({ start_time_ms: undefined as never }, NOW)).toBe('');
  });
});
