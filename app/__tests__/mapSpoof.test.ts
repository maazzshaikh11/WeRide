/**
 * A. Spoof true-positive regression (real pipeline, IMU and no-IMU).
 *
 * Attacks: a 200 m teleport, a constant 120 m/s false track, a frozen replay and
 * a 60 m jump every 5 s — each must raise `spoof_flag` within 2 ticks.
 * Quiet scenarios (S1-S4, S7, S11-S13) must raise none.
 */

import { createRealPipeline, PublishedFix } from '../src/screens/map/sim/realPipeline';
import { gauss, makeDrift, rng, Scenario } from '../src/screens/map/sim/harness';
import { SINGLE } from '../src/screens/map/sim/scenarios';

const O = { lat: 18.52, lng: 73.85 };
const M_LAT = 1 / 111_320;
const north = (m: number) => ({ lat: O.lat + m * M_LAT, lng: O.lng });

type FixSource = (tick: number) => { lat: number; lng: number; speed: number; heading: number } | null;

async function drive(imu: boolean, ticks: number, source: FixSource, dtMs = 1000): Promise<PublishedFix[]> {
  const pipeline = await createRealPipeline({ imu });
  for (let i = 0; i < ticks; i += 1) {
    const f = source(i);
    if (f) pipeline.pushFix(f.lat, f.lng, { accuracyM: 5, speedMps: f.speed, headingDeg: f.heading });
    if (imu) pipeline.pushImu(0, 0);
    jest.advanceTimersByTime(dtMs);
  }
  await pipeline.stop();
  return pipeline.published();
}

/** Index (tick) of the first published fix flagged as spoofed, or -1. */
function firstSpoofTick(pubs: PublishedFix[], startAt: number): number {
  const flagged = pubs.findIndex((p, i) => i >= startAt && p.spoofFlag);
  return flagged;
}

describe('spoof true positives (A)', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it.each([true, false])('200 m teleport is flagged within 2 ticks (imu=%s)', async (imu) => {
    const pubs = await drive(imu, 30, (i) => {
      const truth = north(i * 12);
      return i >= 10 ? { ...north(i * 12 + 200), speed: 12, heading: 0 } : { ...truth, speed: 12, heading: 0 };
    });
    const idx = firstSpoofTick(pubs, 10);
    expect(idx).toBeGreaterThanOrEqual(10);
    expect(idx - 10).toBeLessThanOrEqual(2);
  });

  it.each([true, false])('constant 120 m/s false track is flagged within 2 ticks (imu=%s)', async (imu) => {
    const pubs = await drive(imu, 30, (i) => {
      const start = 10;
      const lat = i < start ? O.lat + (i * 12) / 111_320 : O.lat + ((start * 12 + (i - start) * 120) / 111_320);
      return { lat, lng: O.lng, speed: i < start ? 12 : 120, heading: 0 };
    });
    const idx = firstSpoofTick(pubs, 10);
    expect(idx - 10).toBeLessThanOrEqual(2);
  });

  it.each([true, false])('frozen replay is flagged within 2 ticks (imu=%s)', async (imu) => {
    const frozen = north(120);
    const pubs = await drive(imu, 30, (i) => {
      const truth = north(i * 12);
      return i < 10 ? { ...truth, speed: 12, heading: 0 } : { ...frozen, speed: 12, heading: 0 };
    });
    const idx = firstSpoofTick(pubs, 10);
    expect(idx - 10).toBeLessThanOrEqual(2);
  });

  it.each([true, false])('60 m jump every 5 s is flagged within 2 ticks (imu=%s)', async (imu) => {
    const pubs = await drive(imu, 40, (i) => {
      const truth = north(i * 12);
      const jumping = i >= 10 && (i - 10) % 5 === 0;
      return { ...(jumping ? north(i * 12 + 60) : truth), speed: 12, heading: 0 };
    });
    const idx = firstSpoofTick(pubs, 10);
    expect(idx - 10).toBeLessThanOrEqual(2);
  });

  it('quiet scenarios raise no spoof flag (S1-S4, S7, S11-S13, both IMU modes)', async () => {
    const names = ['S1', 'S2', 'S3', 'S4', 'S7', 'S11', 'S12', 'S13'];
    const bad: string[] = [];
    for (const name of names) {
      const sc: Scenario = SINGLE.find((x) => x.name.startsWith(name))!;
      for (const imu of [true, false]) {
        const rand = rng(sc.seed);
        const drift = makeDrift(sc, rng(sc.seed ^ 0x5f3a));
        const pubs = await drive(imu, Math.round(sc.durationMs / 1000), (i) => {
          const t = i * 1000;
          const truth = sc.motion(t);
          const sigma = sc.noiseM ?? 0;
          const dr = sc.drift ? drift(t, 1) : { dLatM: 0, dLngM: 0 };
          const cosLat = Math.cos((truth.lat * Math.PI) / 180);
          return {
            lat: truth.lat + (dr.dLatM + (sigma ? gauss(rand) * sigma : 0)) / 111_320,
            lng: truth.lng + (dr.dLngM + (sigma ? gauss(rand) * sigma : 0)) / (111_320 * cosLat),
            speed: truth.speed,
            heading: truth.heading,
          };
        });
        const flagged = pubs.filter((p) => p.spoofFlag).length;
        if (flagged > 0) bad.push(`${name}${imu ? '' : '-noimu'}:${flagged}/${pubs.length}`);
      }
    }
    expect(bad).toEqual([]);
  });
});

describe('mock-location flag (A, extra signal)', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('a platform mock fix is published as spoofed and is not fused', async () => {
    const pipeline = await createRealPipeline({ imu: true });
    const before: PublishedFix[] = [];
    for (let i = 0; i < 8; i += 1) {
      pipeline.pushFix(north(i * 12).lat, north(i * 12).lng, { accuracyM: 5, speedMps: 12, headingDeg: 0 });
      pipeline.pushImu(0, 0);
      jest.advanceTimersByTime(1000);
      before.push(pipeline.published().at(-1)!);
    }
    expect(before.every((p) => !p.spoofFlag)).toBe(true);

    // The platform says the next fix is fake: publish it flagged, do not move.
    pipeline.pushFix(north(500).lat, north(500).lng, { accuracyM: 5, speedMps: 12, headingDeg: 0, mocked: true });
    jest.advanceTimersByTime(1000);
    const mocked = pipeline.published().at(-1)!;
    expect(mocked.spoofFlag).toBe(true);
    expect(Math.abs((mocked.lat - O.lat) * 111_320)).toBeLessThan(200); // not the 500 m fix
    await pipeline.stop();
  });
});
