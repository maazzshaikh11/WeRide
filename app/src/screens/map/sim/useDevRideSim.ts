/**
 * In-app Dev Ride Simulator (spec section 7, M1.6).
 *
 * Plays a scenario through the REAL stores so the whole app can be exercised at a
 * desk: the own fix moves along a straight line at ~12 m/s and four virtual riders
 * ride in a loose pack beside it. Off unless ENABLE_MAP_SIM=true at build time.
 */
import { useEffect } from 'react';
import { useRouteStore } from '@routing/client/routeStore';
import { verifiedLocationFromJson } from '../../../models/verifiedLocation';
import { useRidersStore } from '../../../store/ridersStore';
import { useAppStore } from '../../../store/appStore';

const ORIGIN = { lat: 18.52, lng: 73.85 };
const M_LAT = 1 / 111_320;
const SPEED = 12; // m/s
/** Crew offsets from the rider, metres: [north, east, lateral phase]. */
const CREW = [
  { id: 'sim-1', north: 8, east: 3 },
  { id: 'sim-2', north: -6, east: 4 },
  { id: 'sim-3', north: 14, east: -2 },
  { id: 'sim-4', north: -20, east: -3 },
];

export function useDevRideSim(enabled: boolean): void {
  useEffect(() => {
    if (!enabled) return undefined;
    let t = 0;
    const id = setInterval(() => {
      t += 1000;
      const s = t / 1000;
      const meLat = ORIGIN.lat + (s * SPEED) * M_LAT;
      const meLng = ORIGIN.lng;
      const groupId = useAppStore.getState().groupId ?? 'sim-ride';

      useRouteStore.getState().setLastValidLocation(
        verifiedLocationFromJson({
          rider_id: 'sim-self',
          group_id: groupId,
          timestamp_hlc: `${Date.now()}:0`,
          lat: meLat,
          lng: meLng,
          speed_mps: SPEED,
          heading_deg: 0,
          spoof_flag: false,
          nis_score: 1,
          accuracy_m: 5,
        }),
      );

      for (const r of CREW) {
        useRidersStore.getState().upsertRider(
          verifiedLocationFromJson({
            rider_id: r.id,
            group_id: groupId,
            timestamp_hlc: `${Date.now()}:0`,
            lat: meLat + r.north * M_LAT,
            lng: meLng + r.east * M_LAT,
            speed_mps: SPEED,
            heading_deg: 0,
            spoof_flag: false,
            nis_score: 1,
            accuracy_m: 5,
          }),
        );
      }
    }, 1000);
    return () => clearInterval(id);
  }, [enabled]);
}

export const DEV_SIM_RIDERS = CREW.length + 1;
