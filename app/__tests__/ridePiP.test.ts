import { isRidePiPEligible } from '../src/screens/map/live/ridePiP';

const live = { status: 'live' as const, member_ids: ['me', 'other'] };

describe('Android ride PiP eligibility', () => {
  it('allows only the focused Live map of a live ride', () => {
    expect(isRidePiPEligible(live, 'me', true, false)).toBe(true);
  });

  it('rejects meetup/finished rides, non-members, blur, and active SOS', () => {
    expect(isRidePiPEligible({ ...live, status: 'meetup' }, 'me', true, false)).toBe(false);
    expect(isRidePiPEligible({ ...live, status: 'finished' }, 'me', true, false)).toBe(false);
    expect(isRidePiPEligible(live, 'stranger', true, false)).toBe(false);
    expect(isRidePiPEligible(live, 'me', false, false)).toBe(false);
    expect(isRidePiPEligible(live, 'me', true, true)).toBe(false);
  });
});
