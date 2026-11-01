/**
 * Weather for the Ride tab's card — Open-Meteo (https://open-meteo.com, no API key).
 * Current temperature, WMO weather code → plain-language sky, wind speed and today's sunrise, for a point.
 * Any failure resolves to null and the card is simply not shown. Results are cached for 15 minutes per
 * ~1 km cell so re-opening the tab does not re-request.
 */
export interface Weather {
  tempC: number;
  /** WMO weather interpretation code, when reported. */
  code: number | null;
  /** "Clear sky", "Light rain", … */
  sky: string;
  /** True for fair-weather codes (clear / mainly clear / partly cloudy): the card uses the sun icon. */
  fair: boolean;
  windKmh: number;
  /** Precipitation right now, mm (0 when dry or unreported). */
  precipMm: number;
  /** Local time of today's sunrise as "6:24 AM", null when not reported. */
  sunrise: string | null;
  /** Local time of today's sunset as "6:41 PM", null when not reported. */
  sunset: string | null;
}

export const WEATHER_TTL_MS = 15 * 60_000;
const REQUEST_TIMEOUT_MS = 6000;

// WMO weather interpretation codes (WW) as documented by Open-Meteo.
const SKY: Record<number, string> = {
  0: 'Clear sky', 1: 'Mostly clear', 2: 'Partly cloudy', 3: 'Overcast',
  45: 'Fog', 48: 'Freezing fog',
  51: 'Light drizzle', 53: 'Drizzle', 55: 'Heavy drizzle', 56: 'Freezing drizzle', 57: 'Freezing drizzle',
  61: 'Light rain', 63: 'Rain', 65: 'Heavy rain', 66: 'Freezing rain', 67: 'Freezing rain',
  71: 'Light snow', 73: 'Snow', 75: 'Heavy snow', 77: 'Snow grains',
  80: 'Light showers', 81: 'Showers', 82: 'Heavy showers', 85: 'Snow showers', 86: 'Heavy snow showers',
  95: 'Thunderstorm', 96: 'Thunderstorm with hail', 99: 'Thunderstorm with hail',
};

export function skyFromCode(code: number | null): string {
  if (code == null) return 'Weather';
  return SKY[code] ?? 'Weather';
}

const num = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
};

/** "2026-10-11T06:24" (local, from `timezone=auto`) → "6:24 AM". */
export function formatSunrise(iso: unknown): string | null {
  if (typeof iso !== 'string') return null;
  const m = /T(\d{2}):(\d{2})/.exec(iso);
  if (!m) return null;
  const h = Number(m[1]);
  return `${h % 12 === 0 ? 12 : h % 12}:${m[2]} ${h < 12 ? 'AM' : 'PM'}`;
}

/**
 * Parses an Open-Meteo /v1/forecast response (`current=` + `daily=sunrise`). Also accepts the older
 * `current_weather` block. Returns null when there is no usable temperature.
 */
export function parseWeather(json: any): Weather | null {
  if (!json || typeof json !== 'object') return null;
  const cur = json.current ?? null;
  const legacy = json.current_weather ?? null;
  const tempC = num(cur?.temperature_2m) ?? num(legacy?.temperature);
  if (tempC == null) return null;
  const code = num(cur?.weather_code) ?? num(legacy?.weathercode);
  const windKmh = num(cur?.wind_speed_10m) ?? num(legacy?.windspeed) ?? 0;
  const precipMm = num(cur?.precipitation) ?? 0;
  return {
    tempC,
    code,
    sky: skyFromCode(code),
    fair: code != null && code <= 2,
    windKmh,
    precipMm,
    sunrise: formatSunrise(Array.isArray(json.daily?.sunrise) ? json.daily.sunrise[0] : null),
    sunset: formatSunrise(Array.isArray(json.daily?.sunset) ? json.daily.sunset[0] : null),
  };
}

export function weatherUrl(lat: number, lng: number): string {
  return (
    'https://api.open-meteo.com/v1/forecast' +
    `?latitude=${lat.toFixed(4)}&longitude=${lng.toFixed(4)}` +
    '&current=temperature_2m,weather_code,wind_speed_10m,precipitation' +
    '&daily=sunrise,sunset&timezone=auto&forecast_days=1&wind_speed_unit=kmh'
  );
}

/** "6:24 AM" -> minutes since midnight (null when unparsable). */
function clockToMinutes(s: string | null | undefined): number | null {
  const m = /(\d{1,2}):(\d{2})\s*(AM|PM)/i.exec(s ?? '');
  if (!m) return null;
  let h = Number(m[1]) % 12;
  if (/PM/i.test(m[3])) h += 12;
  return h * 60 + Number(m[2]);
}

/** True between today's sunrise and sunset; falls back to 06:00–18:00 when not reported. */
export function isDaylight(w: Pick<Weather, 'sunrise' | 'sunset'>, now: Date = new Date()): boolean {
  const mins = now.getHours() * 60 + now.getMinutes();
  const rise = clockToMinutes(w.sunrise);
  const set = clockToMinutes(w.sunset);
  if (rise != null && set != null) return mins >= rise && mins < set;
  return mins >= 6 * 60 && mins < 18 * 60;
}

const cache = new Map<string, { at: number; value: Weather }>();
const cellKey = (lat: number, lng: number) => `${lat.toFixed(2)},${lng.toFixed(2)}`;

/** Test hook. */
export function clearWeatherCache(): void {
  cache.clear();
}

/** Current weather at a point, or null on any failure (offline, HTTP error, unexpected body, timeout). */
/** OpenWeatherMap current weather (metric). Used first when an API key is configured. */
export function owmUrl(lat: number, lng: number, apiKey: string): string {
  return (
    'https://api.openweathermap.org/data/2.5/weather' +
    `?lat=${lat.toFixed(4)}&lon=${lng.toFixed(4)}&appid=${apiKey}&units=metric`
  );
}

/** Parses an OpenWeatherMap /data/2.5/weather response. Null when unusable. */
export function parseOwmWeather(json: any): Weather | null {
  if (!json || typeof json !== 'object') return null;
  const tempC = num(json.main?.temp);
  if (tempC == null) return null;
  const w = Array.isArray(json.weather) ? json.weather[0] ?? null : null;
  const id = Number(w?.id);
  const desc = typeof w?.description === 'string' ? w.description.trim() : '';
  const sky = desc ? desc[0].toUpperCase() + desc.slice(1) : 'Weather';
  const sunriseEpoch = num(json.sys?.sunrise);
  const sunsetEpoch = num(json.sys?.sunset);
  // OWM returns epoch seconds; format in the PHONE'S local time (toISOString would
  // print UTC: 6:38 AM IST showed up as 1:08 AM).
  const toClock = (e: number | null) => {
    if (e == null) return null;
    const d = new Date(e * 1000);
    const h = d.getHours();
    const m = String(d.getMinutes()).padStart(2, '0');
    return `${h % 12 === 0 ? 12 : h % 12}:${m} ${h < 12 ? 'AM' : 'PM'}`;
  };
  return {
    tempC,
    code: null, // OWM uses its own condition ids, not WMO codes
    sky,
    fair: Number.isFinite(id) && id >= 800 && id <= 802,
    windKmh: (num(json.wind?.speed) ?? 0) * 3.6,
    precipMm: num(json.rain?.['1h']) ?? num(json.snow?.['1h']) ?? 0,
    sunrise: toClock(sunriseEpoch),
    sunset: toClock(sunsetEpoch),
  };
}

/**
 * Current weather at a point, or null on any failure (offline, HTTP error, unexpected body, timeout).
 * OpenWeatherMap first when a key is given, Open-Meteo (keyless) as the fallback.
 */
export async function fetchWeather(
  lat: number,
  lng: number,
  now: number = Date.now(),
  owmApiKey?: string | null,
): Promise<Weather | null> {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  const key = cellKey(lat, lng);
  const hit = cache.get(key);
  if (hit && now - hit.at < WEATHER_TTL_MS) return hit.value;
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS) : null;
  try {
    if (owmApiKey && owmApiKey.trim()) {
      try {
        const owm = await fetch(owmUrl(lat, lng, owmApiKey.trim()), controller ? { signal: controller.signal } : undefined);
        if (owm.ok) {
          const w = parseOwmWeather(await owm.json());
          if (w) {
            cache.set(key, { at: now, value: w });
            return w;
          }
        }
      } catch {
        // fall through to Open-Meteo
      }
    }
    const res = await fetch(weatherUrl(lat, lng), controller ? { signal: controller.signal } : undefined);
    if (!res.ok) return null;
    const w = parseWeather(await res.json());
    if (w) cache.set(key, { at: now, value: w });
    return w;
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}
