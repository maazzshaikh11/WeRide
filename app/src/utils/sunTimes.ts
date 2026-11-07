/**
 * Sunrise / sunset from the rider's position and the date — computed on device,
 * no network, no dependency.
 *
 * This is the standard low-precision solar position (NOAA / SunCalc), accurate to
 * about a minute at mid latitudes, which is all a day/night style switch needs.
 * Polar day/night returns null; callers treat "no sunrise or no sunset" as day.
 */

const RAD = Math.PI / 180;
const DAY_MS = 86_400_000;
const J1970 = 2_440_588;
const J2000 = 2_451_545;
const OBLIQUITY = RAD * 23.4397;

const toDays = (date: Date): number => date.valueOf() / DAY_MS - 0.5 + J1970 - J2000;
const fromJulian = (julian: number): Date => new Date((julian + 0.5 - J1970) * DAY_MS);

const solarMeanAnomaly = (d: number): number => RAD * (357.5291 + 0.98560028 * d);
const eclipticLongitude = (m: number): number =>
  m + RAD * (1.9148 * Math.sin(m) + 0.02 * Math.sin(2 * m) + 0.0003 * Math.sin(3 * m)) + RAD * 102.9372 + Math.PI;

/** Solar transit as a JULIAN day (J2000 + ds + ...), not days since J2000. */
function solarTransit(ds: number, m: number, l: number): number {
  return J2000 + ds + 0.0053 * Math.sin(m) - 0.0069 * Math.sin(2 * l);
}

/** Hour angle of the sun at altitude `h` (radians) for latitude and declination. */
function hourAngle(h: number, phi: number, dec: number): number | null {
  const cos = (Math.sin(h) - Math.sin(phi) * Math.sin(dec)) / (Math.cos(phi) * Math.cos(dec));
  if (cos < -1 || cos > 1) return null; // polar day / polar night
  return Math.acos(cos);
}

export interface SunTimes {
  sunrise: Date;
  sunset: Date;
}

/** Sunrise and sunset for the local calendar day containing `date`. */
export function sunTimes(date: Date, lat: number, lng: number): SunTimes | null {
  const lw = RAD * -lng;
  const phi = RAD * lat;
  const d = toDays(date);
  const n = Math.round(d - 0.0009 - lw / (2 * Math.PI));
  const ds = 0.0009 + lw / (2 * Math.PI) + n;
  const m = solarMeanAnomaly(ds);
  const l = eclipticLongitude(m);
  const dec = Math.asin(Math.sin(OBLIQUITY) * Math.sin(l));
  const w = hourAngle(RAD * -0.833, phi, dec); // -0.833° = refraction + solar radius
  if (w == null) return null;
  const jNoon = solarTransit(ds, m, l);
  // solarTransit returns a JULIAN day (J2000 + ds + ...), so convert with
  // fromJulian — adding J2000 again lands the result ~6700 years in the future.
  return {
    sunrise: fromJulian(jNoon - w / (2 * Math.PI)),
    sunset: fromJulian(jNoon + w / (2 * Math.PI)),
  };
}

/**
 * True between sunrise and sunset. No position (or a polar day/night) is treated
 * as day, which keeps the map in the light style rather than guessing at night.
 */
export function isDaylight(date: Date, lat: number | null | undefined, lng: number | null | undefined): boolean {
  if (lat == null || lng == null || !Number.isFinite(lat) || !Number.isFinite(lng)) return true;
  if (Math.abs(lat) > 89.9) return true; // pole: irrelevant for this product, avoid noise
  const t = sunTimes(date, lat, lng);
  if (!t) return true;
  const ms = date.getTime();
  return ms >= t.sunrise.getTime() && ms < t.sunset.getTime();
}
