/**
 * Unit formatting — km/mi presentation helper.
 * Reads settingsStore so every distance/speed in the Ember UI follows the
 * rider's Units choice for real.
 */
import { useSettingsStore } from '../store/settingsStore';

const MI_PER_KM = 0.621371;

/**
 * Display ceiling for road speeds. Anything faster is not a motorcycle —
 * it's a corrupt GPS/EKF fix (e.g. ~26,884 m/s seen from the emulator
 * pipeline). Presentation refuses to render it as fact and shows "—"
 * instead. Root-cause fix belongs in modules/tracking (Person A).
 */
export const MAX_DISPLAY_KMH = 299;

export function isPlausibleSpeedKmh(kmh: number | null | undefined): kmh is number {
  return kmh != null && Number.isFinite(kmh) && kmh >= 0 && kmh <= MAX_DISPLAY_KMH;
}

export function useUnits(): 'km' | 'mi' {
  return useSettingsStore((s) => s.units);
}

export function formatKm(km: number | null | undefined, units: 'km' | 'mi'): string {
  if (km == null || !Number.isFinite(km)) return '—';
  if (units === 'mi') return `${(km * MI_PER_KM).toFixed(1)} mi`;
  return `${km.toFixed(1)} km`;
}

export function formatSpeedKmh(kmh: number | null | undefined, units: 'km' | 'mi'): string {
  if (!isPlausibleSpeedKmh(kmh)) return '—';
  if (units === 'mi') return `${Math.round(kmh * MI_PER_KM)} mph`;
  return `${Math.round(kmh)} km/h`;
}
