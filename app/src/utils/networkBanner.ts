/**
 * Network banner transitions for the live map.
 *
 * The riders store starts as "disconnected" and flips to "connected" a moment
 * after the map mounts. That first connect is NOT a recovery — announcing
 * "active again, position resynced" every time a ride opens is wrong. A banner
 * is only shown once the socket has actually been up and then dropped.
 */
export interface NetworkTracker {
  everConnected: boolean;
  prev: boolean | null;
}

export type BannerState = 'lost' | 'recovered' | null;

/**
 * The rider's own position is stale after this long (ms). A socket blip while
 * the position still flows is not an outage: the rider is on the map, the crew
 * sees them — there is nothing to announce.
 */
export const LOCATION_STALE_MS = 20_000;

/**
 * The banner state. `connected` is the socket; `positionFresh` says the rider's
 * own last fix is still recent. The "Connection lost" plate appears only when
 * BOTH are bad — a dropped socket on its own (a handover, the app going to the
 * background) must not shout at the rider.
 *
 * `positionFresh` defaults to false: with no information about the position,
 * the old behaviour (announce the drop) stands.
 */
export function nextNetworkBanner(
  tracker: NetworkTracker,
  connected: boolean,
  positionFresh = false,
): { tracker: NetworkTracker; banner: BannerState } {
  const { everConnected, prev } = tracker;
  const reallyDown = !connected && !positionFresh;
  let banner: BannerState = null;
  if (prev === true && reallyDown) banner = 'lost';
  else if (prev === false && !reallyDown && everConnected) banner = 'recovered';
  return {
    tracker: { everConnected: everConnected || connected, prev: connected },
    banner,
  };
}
