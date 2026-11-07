/**
 * Scenario catalogue (spec section 7). Ground truth is a motion law over a
 * synthetic route east of the origin: 0 → 5 km due north, one turn, one stop.
 */
import { Motion, Scenario } from './harness';
import { alongPoint, cumOf } from '../nav/navPipeline';

const ORIGIN = { lat: 18.52, lng: 73.85 };
const M_LAT = 1 / 111_320;

/** North of the origin, metres. */
const north = (m: number) => ({ lat: ORIGIN.lat + m * M_LAT, lng: ORIGIN.lng });
/** A straight 5 km route north (contract order [lat,lng]). */
export const ROUTE: Array<[number, number]> = Array.from({ length: 6 }, (_, i) => [north(i * 1000).lat, north(i * 1000).lng]);
/** A parallel road 20 m east of the route (S6). */
export const PARALLEL_ROUTE: Array<[number, number]> = ROUTE.map(([lat, lng]) => [lat, lng + 20 / (111_320 * Math.cos((18.52 * Math.PI) / 180))]);

const straight = (speed: number): Motion => (t) => ({ ...north((t / 1000) * speed), speed, heading: 0 });

/** Stop-and-go: 0 → 15 → 0 over 20 s, then PARKED (S3, S6, S7).
 *  The parabola is clamped at s=20: without the clamp the "stopped" rider moved
 *  BACKWARDS for the last 5 s of S3, which inflated every along-track error
 *  measured on that scenario (found in item 2 / G6). */
const stopAndGo: Motion = (t) => {
  const s = t / 1000;
  const ss = Math.min(s, 20);
  const v = ss < 5 ? 3 * ss : ss < 15 ? 15 : Math.max(0, 15 - 3 * (ss - 15));
  const distance =
    ss < 5 ? 1.5 * ss * ss : ss < 15 ? 37.5 + 15 * (ss - 5) : 187.5 + 15 * (ss - 15) - 1.5 * (ss - 15) ** 2;
  return { ...north(distance), speed: v, heading: 0 };
};

/** Crawl at 0.5 m/s for 10 s, then accelerate (S7 hold release). */
const crawlThenGo: Motion = (t) => {
  const s = t / 1000;
  if (s < 10) return { ...north(0.5 * s), speed: 0.5, heading: 0 };
  const d = 5 + 0.5 * (s - 10) + 0.75 * (s - 10) ** 2;
  return { ...north(d), speed: 0.5 + 1.5 * (s - 10), heading: 0 };
};

/** 90° turns at 8 m/s (S2, S9). */
const turns: Motion = (t) => {
  const s = t / 1000;
  if (s < 5) return { ...north(8 * s), speed: 8, heading: 0 };
  const east = 8 * (s - 5);
  const p = north(40);
  return { lat: p.lat - east * M_LAT * 0, lng: p.lng + east / (111_320 * Math.cos((ORIGIN.lat * Math.PI) / 180)), speed: 8, heading: 90 };
};

/** S12: a road with 25 m bends — the truth follows the polyline at 8 m/s. */
const bendRoute: Array<[number, number]> = [];
for (let i = 0; i <= 12; i += 1) {
  const east = i % 2 === 0 ? -25 : 25;
  bendRoute.push([north(i * 150).lat, north(0).lng + east / (111_320 * Math.cos((ORIGIN.lat * Math.PI) / 180))]);
}
const bendCum = cumOf(bendRoute);
const bendMotion: Motion = (t) => {
  const alongM = Math.min(8 * (t / 1000), bendCum[bendCum.length - 1]);
  const p = alongPoint(bendRoute, bendCum, alongM) ?? north(0);
  const ahead = alongPoint(bendRoute, bendCum, alongM + 5) ?? p;
  const heading = (Math.atan2(ahead.lng - p.lng, ahead.lat - p.lat) * 180) / Math.PI;
  return { lat: p.lat, lng: p.lng, speed: 8, heading: (heading + 360) % 360 };
};

/** S13: 0 → 15 m/s in 4 s, then cruise (3.75 m/s²). */
const launch: Motion = (t) => {
  const s = t / 1000;
  if (s < 4) return { ...north(0.5 * 3.75 * s * s), speed: 3.75 * s, heading: 0 };
  const d = 0.5 * 3.75 * 16 + 15 * (s - 4);
  return { ...north(d), speed: 15, heading: 0 };
};

const base = (name: string, motion: Motion, extra: Partial<Scenario> = {}): Scenario => ({
  name,
  durationMs: 30_000,
  hz: 1,
  motion,
  route: ROUTE,
  seed: 7,
  ...extra,
});

export const SINGLE: Scenario[] = [
  base('S1 straight 12 m/s', straight(12), { noiseM: 5, durationMs: 60_000, measureLateral: true }),
  base('S2 90° turns 8 m/s', turns, { noiseM: 5 }),
  base('S3 stop-and-go', stopAndGo, { noiseM: 5, durationMs: 25_000 }),
  base('S4 stationary 60 s', () => ({ ...north(0), speed: 0, heading: 0 }), { noiseM: 5, durationMs: 60_000, measureLateral: true }),
  base('S5 6 s GPS dropout', straight(12), { noiseM: 5, dropouts: [[10_000, 16_000]], durationMs: 30_000 }),
  base('S6 parallel road 20 m', straight(12), { noiseM: 5, route: PARALLEL_ROUTE, durationMs: 30_000, measureLateral: true }),
  base('S7 crawl then go', crawlThenGo, { noiseM: 5, durationMs: 30_000 }),
  base('S8 single 60 m fix jump', straight(12), { noiseM: 0, durationMs: 20_000, measureLateral: true, jumpAt: { tMs: 10_000, offsetM: 60 } }),
  base('S9 U-turn', stopAndGo, { noiseM: 5, durationMs: 25_000 }),
  base('S10 leave route then return', straight(12), { noiseM: 5, durationMs: 30_000 }),
  base('S11 slow drift + multipath', straight(10), {
    noiseM: 0,
    durationMs: 120_000,
    measureLateral: true,
    drift: { tauS: 30, sigmaM: 8, bursts: [{ atMs: 30_000, durMs: 6000, offsetM: 20 }, { atMs: 65_000, durMs: 6000, offsetM: 20 }, { atMs: 95_000, durMs: 6000, offsetM: 20 }] },
  }),
  base('S12 25 m bends at 8 m/s', bendMotion, { noiseM: 3, durationMs: 90_000, route: bendRoute, measureLateral: true }),
  // S14 (item 1): urban canyon — the platform keeps reporting 40-60 m accuracy for
  // 20 s while the rider moves at 10 m/s. Input cleaning would drop every fix and
  // freeze the puck; the rescue must keep it moving with an inflated R.
  base('S14 urban canyon 40-60 m', straight(10), {
    noiseM: 15,
    durationMs: 20_000,
    accuracyAt: (t) => 40 + ((Math.floor(t / 1000) % 3) * 20) / 2,
    measureLateral: true,
  }),
  // S15 (C4): a road crossing the route at 90 degrees (flyover / junction). The
  // rider passes within 5 m of the route line but is never on it.
  base('S15 crossing road 90 deg', (t) => {
    const s = t / 1000;
    const across = 200; // crosses the route line at t = 10 s
    return {
      lat: north(across).lat + 0 * M_LAT,
      lng: ORIGIN.lng + ((8 * s - 80) / (111_320 * Math.cos((ORIGIN.lat * Math.PI) / 180))),
      speed: 8,
      heading: 90,
    };
  }, { noiseM: 3, durationMs: 20_000, measureLateral: true }),
  base('S13 0 to 15 m/s in 4 s', launch, { noiseM: 5, durationMs: 20_000, measureLateral: true }),
];

export const GROUP: Scenario[] = [
  base('G-A pack of 5', straight(12), { noiseM: 5, crew: 5, jitterMs: 300, loss: 0.05, durationMs: 60_000 }),
  base('G-B rider joins/leaves', straight(12), { noiseM: 5, crew: 5, durationMs: 30_000 }),
  base('G-C reconnect 300 m off', straight(12), { noiseM: 5, crew: 5, durationMs: 20_000 }),
  base('G-D rider silent 12 s', straight(12), { noiseM: 5, crew: 5, durationMs: 30_000 }),
  base('G-E SOS raised and cleared', straight(12), { noiseM: 5, crew: 5, durationMs: 30_000 }),
  base('G-F 25-rider stress', straight(12), { noiseM: 5, crew: 25, durationMs: 20_000 }),
  base('G-G background pause/resume', straight(12), { noiseM: 5, crew: 5, durationMs: 40_000 }),
];

export const ALL: Scenario[] = [...SINGLE, ...GROUP];
