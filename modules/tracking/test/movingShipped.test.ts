/**
 * Moving-rider accuracy with the settings the app ships (1 Hz tick, holdFix, predictPublish,
 * realDt, cleanInput on), against the raw GPS stream, on a 300 s urban ride profile.
 *
 * Unlike ekfVsRaw.test.ts (100 ms tick, no IMU, predictPublish off, so the filter never predicts),
 * this drives the filter the way app/src/services/rideTracking.ts does.
 *
 * Reproduce: npx jest test/movingShipped.test.ts --silent=false
 */
import { TrackingService } from '../src/trackingService';
import { Ekf } from '../src/ekf';
import { HLC } from '@hazard/hlc/hlc';

jest.mock('../src/permissions', () => ({ requestLocationPermission: jest.fn().mockResolvedValue(true) }));
jest.mock('../src/ekfStore', () => ({ persistEkf: jest.fn(), loadEkfState: jest.fn() }));
jest.mock('../src/hlcStore', () => ({ persistHlc: jest.fn(), loadHlc: jest.fn(), HLC_MMKV_KEY: 'hlc_state', _resetMmkvForTest: jest.fn() }));
jest.mock('react-native-geolocation-service', () => ({}), { virtual: true });
jest.mock('react-native-background-geolocation', () => ({}), { virtual: true });
jest.mock('react-native-sensors', () => ({}), { virtual: true });
jest.mock('socket.io-client', () => ({}), { virtual: true });
jest.mock('@react-native-firebase/firestore', () => ({}), { virtual: true });

const M = 111320;
const HOME = { lat: 19.1527, lng: 72.8344 };
const COS = Math.cos((HOME.lat * Math.PI) / 180);
const STEP = 0.1; // s, truth integration step
const DURATION = 300; // s
const SEEDS = 30;

function rng(seed: number) {
  let a = seed >>> 0;
  const u = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return () => Math.sqrt(-2 * Math.log(1 - u())) * Math.cos(2 * Math.PI * u());
}

/** [until s, acceleration m/s², yaw rate °/s]: launch, cruise, bends, slow, stop, relaunch. */
const PROFILE: Array<[number, number, number]> = [
  [5, 0, 0], [13, 1.5, 0], [50, 0, 0], [60, 0, 9], [95, 0, 0], [105, 0, -9], [130, 0, 0],
  [136, -2, 0], [160, 0, 0], [170, 1.5, 0], [210, 0, 0], [240, 0, 3], [270, 0, 0], [276, -1.5, 0], [300, 0, 0],
];
interface Pt { x: number; y: number; v: number; h: number; a: number; w: number }
function truth(): Pt[] {
  const out: Pt[] = [];
  let x = 0, y = 0, v = 0, h = 40;
  for (let i = 0; i <= DURATION / STEP; i++) {
    const seg = PROFILE.find((p) => i * STEP < p[0]) ?? PROFILE[PROFILE.length - 1];
    const v1 = Math.max(0, v + seg[1] * STEP);
    const a = (v1 - v) / STEP;
    out.push({ x, y, v, h, a, w: seg[2] });
    const s = ((v + v1) / 2) * STEP;
    x += s * Math.sin((h * Math.PI) / 180);
    y += s * Math.cos((h * Math.PI) / 180);
    v = v1;
    h = (h + seg[2] * STEP + 360) % 360;
  }
  return out;
}
const TRUTH = truth();
const truthAt = (s: number) => TRUTH[Math.min(TRUTH.length - 1, Math.max(0, Math.round(s / STEP)))];

type Noise = { sigma: number; tau: number }; // per-axis σ; tau 0 = white, else Gauss-Markov
const PARKED: Pt = { x: 0, y: 0, v: 0, h: 0, a: 0, w: 0 };
async function run(seed: number, noise: Noise, imu: boolean, parked = false) {
  const at = (s: number) => (parked ? PARKED : truthAt(s));
  const g = rng(seed);
  const yawBias = 1.5 * (seed % 2 ? 1 : -1);
  const accBias = 0.1 * (seed % 4 < 2 ? 1 : -1);
  let cb: any;
  let popFrom = 0;
  let now = 0;
  const pubs: Array<{ t: number; x: number; y: number }> = [];
  const service = new TrackingService({
    ekf: new Ekf({ lat: 0, lng: 0, speed: 0, heading: 0 }),
    sensors: {
      start: async (c: any) => { cb = c; },
      stop: async () => undefined,
      popImuSample: () => {
        if (!imu) return null;
        let a = 0, w = 0, n = 0;
        for (let s = popFrom; s < now - 1e-6; s += STEP) { const p = at(s); a += p.a; w += p.w; n++; }
        popFrom = now;
        return n ? { accelForward: a / n + accBias + 0.3 * g(), headingRate: w / n + yawBias + 0.5 * g() } : null;
      },
    } as never,
    publisher: {
      publish: (p: any) => pubs.push({ t: now, x: (p.lng - HOME.lng) * M * COS, y: (p.lat - HOME.lat) * M }),
      fetchGroupLastKnown: async () => [], seedRiders: () => undefined,
    } as never,
    hlc: HLC.fresh(),
    tickMs: 1000, holdFix: true, predictPublish: true, realDt: true, cleanInput: true,
  } as never);
  await service.start();
  const fixes: Array<{ t: number; x: number; y: number }> = [];
  let ex = noise.sigma * g(), ey = noise.sigma * g();
  // GPS fix every second, half a second out of phase with the 1 Hz tick.
  for (let k = 0; k < DURATION; k++) {
    now = k + 0.5;
    jest.advanceTimersByTime(500);
    const p = at(now);
    const phi = noise.tau ? Math.exp(-1 / noise.tau) : 0;
    const q = noise.sigma * Math.sqrt(1 - phi * phi);
    ex = phi * ex + q * g(); ey = phi * ey + q * g();
    const f = { t: now, x: p.x + ex, y: p.y + ey };
    fixes.push(f);
    cb.onGpsFix(HOME.lat + f.y / M, HOME.lng + f.x / (M * COS), {
      accuracyM: noise.sigma * 1.5, speedMps: Math.max(0, p.v + 0.3 * g()), headingDeg: p.v > 1 ? p.h + 3 * g() : null,
    });
    now = k + 1;
    jest.advanceTimersByTime(500);
  }
  await service.stop();
  return { pubs, fixes };
}

function score(pts: Array<{ t: number; x: number; y: number }>) {
  const moving: number[] = [], stopped: number[] = [];
  let excess = 0, n = 0;
  pts.forEach((p, i) => {
    if (p.t < 10) return; // filter start-up
    const q = truthAt(p.t);
    (q.v > 1 ? moving : stopped).push(Math.hypot(p.x - q.x, p.y - q.y));
    if (i) {
      const a = pts[i - 1], b = truthAt(a.t);
      excess += Math.hypot(p.x - a.x - (q.x - b.x), p.y - a.y - (q.y - b.y)); n++;
    }
  });
  const rms = (e: number[]) => Math.sqrt(e.reduce((s, v) => s + v * v, 0) / e.length);
  const p95 = [...moving].sort((a, b) => a - b)[Math.floor(moving.length * 0.95)];
  return { rms: rms(moving), p95, stop: rms(stopped), step: excess / n };
}

describe('moving rider, shipped configuration', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('compares raw GPS and the EKF over a 300 s urban profile', async () => {
    const rows: Record<string, unknown>[] = [];
    for (const noise of [{ sigma: 5, tau: 0 }, { sigma: 10, tau: 0 }, { sigma: 5, tau: 20 }, { sigma: 10, tau: 20 }]) {
      const acc: Record<string, ReturnType<typeof score>[]> = { rawAtFix: [], rawHeld: [], ekfNoImu: [], ekfImu: [] };
      for (let s = 1; s <= SEEDS; s++) {
        const a = await run(s, noise, false);
        const b = await run(s, noise, true);
        acc.rawAtFix.push(score(a.fixes));
        acc.rawHeld.push(score(a.fixes.map((f) => ({ ...f, t: f.t + 0.5 }))));
        acc.ekfNoImu.push(score(a.pubs));
        acc.ekfImu.push(score(b.pubs));
      }
      for (const [k, v] of Object.entries(acc)) {
        const m = (f: 'rms' | 'p95' | 'stop' | 'step') => +(v.reduce((x, y) => x + y[f], 0) / v.length).toFixed(2);
        const mean = v.reduce((x, y) => x + y.rms, 0) / v.length;
        const sd = Math.sqrt(v.reduce((x, y) => x + (y.rms - mean) ** 2, 0) / (v.length - 1));
        const wins = v.filter((y, i) => y.rms < acc.rawAtFix[i].rms).length;
        rows.push({ sigma: noise.sigma, tau: noise.tau, k, rms: m('rms'), sd: +sd.toFixed(2), p95: m('p95'), stoppedRms: m('stop'), stepErr: m('step'), wins });
      }
    }
    console.log('MOVING_SHIPPED\n' + rows.map((r) => JSON.stringify(r)).join('\n'));
    expect(rows).toHaveLength(16);
  }, 90000);

  it('traces no false path while parked', async () => {
    const path = (p: Array<{ x: number; y: number }>) => p.reduce((s, q, i) => (i ? s + Math.hypot(q.x - p[i - 1].x, q.y - p[i - 1].y) : 0), 0);
    let raw = 0, noImu = 0, withImu = 0;
    for (let s = 1; s <= SEEDS; s++) {
      const a = await run(s, { sigma: 10, tau: 0 }, false, true);
      raw += path(a.fixes) / SEEDS;
      noImu += path(a.pubs) / SEEDS;
      withImu += path((await run(s, { sigma: 10, tau: 0 }, true, true)).pubs) / SEEDS;
    }
    console.log('PARKED_SHIPPED ' + JSON.stringify({ seconds: DURATION, rawM: +raw.toFixed(1), ekfM: +noImu.toFixed(1), ekfImuM: +withImu.toFixed(1) }));
    expect(noImu).toBeLessThan(raw);
  }, 90000);
});
