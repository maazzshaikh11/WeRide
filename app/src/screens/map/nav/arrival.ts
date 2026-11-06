/**
 * Arrival detection (M2.4/M5.4): a pure predicate so the HUD and the flow agree.
 */
import { LatLng } from './navPipeline';

const M_PER_DEG_LAT = 111_320;

export function metersBetween(a: LatLng, b: LatLng): number {
  const dNorth = (b.lat - a.lat) * M_PER_DEG_LAT;
  const dEast = (b.lng - a.lng) * M_PER_DEG_LAT * Math.cos((a.lat * Math.PI) / 180);
  return Math.hypot(dNorth, dEast);
}

/**
 * Within `max(25 m, accuracy)` of the destination and slower than 3 m/s.
 * The accuracy term is what stops a 40 m-accurate fix from "arriving" 10 m early.
 */
export function isArrived(
  pos: LatLng | null | undefined,
  destination: LatLng | null | undefined,
  speedMps: number,
  accuracyM: number,
): boolean {
  if (!pos || !destination) return false;
  const radius = Math.max(25, Number.isFinite(accuracyM) ? accuracyM : 25);
  return metersBetween(pos, destination) <= radius && speedMps < 3;
}
