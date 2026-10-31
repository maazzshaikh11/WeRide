/**
 * Which of our own fixes may be published to the crew.
 *
 * Split out of `services/ownLocationPublisher` on purpose: the publisher pulls
 * in the tracking module (and with it Firebase), and the map overlay must not
 * drag that into the map just to ask "may I publish this fix?".
 */
import { MAX_USABLE_ACCURACY_M } from '@tracking/fixConsensus';
import type { VerifiedLocation } from '../models/verifiedLocation';

/**
 * The same limit the tracking filter applies: a fix the filter accepted is
 * usable, a worse one is not. (It used to be 50 m, which silently threw away
 * every urban fix — the rider then had no position at all: no marker, no
 * speed, no ETA and no hazard reports.)
 */
export const ACCEPTABLE_ACCURACY_M = MAX_USABLE_ACCURACY_M;

/** True when a fix may be used as the rider's position for routing/reporting. */
export function isUsableOwnFix(fix: VerifiedLocation): boolean {
  return (
    Number.isFinite(fix.lat) &&
    Number.isFinite(fix.lng) &&
    !fix.spoof_flag &&
    fix.accuracy_m <= ACCEPTABLE_ACCURACY_M
  );
}
