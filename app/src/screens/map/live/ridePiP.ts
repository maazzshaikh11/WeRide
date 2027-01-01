import type { Ride } from '../../../models/domain';

/** Android PiP is only for the Live map of a live ride; SOS keeps the full app in front. */
export function isRidePiPEligible(
  ride: Pick<Ride, 'status' | 'member_ids'> | null | undefined,
  uid: string | null | undefined,
  focused: boolean,
  sosActive: boolean,
): boolean {
  return !!ride && ride.status === 'live' && !!uid && ride.member_ids.includes(uid) && focused && !sosActive;
}
