/**
 * D1 — G7 truth-versus-published classification.
 *
 * Runs S3 (stop-and-go) and S7 (crawl then go) through the real TrackingService
 * with holdFix ON and OFF, with and without IMU, and records every tick from the
 * service's own debug trace: published step, truth step, allowance, innovation,
 * hold state, speeds. Classifies a step as LEGITIMATE motion (the rider really
 * moved that far) or ARTIFICIAL catch-up (the published point moved while the
 * truth barely did).
 */
jest.mock('react-native-geolocation-service', () => ({
  requestAuthorization: jest.fn(async () => 'granted'),
  watchPosition: jest.fn(),
  clearWatch: jest.fn(),
}), { virtual: true });
jest.mock('react-native-sensors', () => ({
  accelerometer: { subscribe: jest.fn() },
  gyroscope: { subscribe: jest.fn() },
  setUpdateIntervalForType: jest.fn(),
}), { virtual: true });

import { drainHolds, drainRawFixes, drainTicks, setDebugTraceEnabled } from '@tracking/debugTrace';
import { makeDrift, meters as metersOf, rng, Scenario } from '../src/screens/map/sim/harness';
import { createRealPipeline, PublishedFix } from '../src/screens/map/sim/realPipeline';
import { SINGLE } from '../src/screens/map/sim/scenarios';

interface Row {
  tMs: number;
  dtS: number;
  vTruth: number;
  vPlatform: number;
  vFilter: number;
  fresh: boolean;
  hold: string;
  innovM: number;
  stepM: number;
  truthStepM: number;
  allowanceM: number;
  excessM: number;
  cls: string;
}

async function run(sc: Scenario, imu: boolean, holdFix: boolean): Promise<{ rows: Row[]; pubs: PublishedFix[]; holds: ReturnType<typeof drainHolds>; spoofs: number; stopErrM: number | null }> {
  drainTicks();
  drainRawFixes();
  drainHolds();
  const pipe = await createRealPipeline({ imu, holdFix, predictPublish: false });
  const rand = rng(sc.seed);
  const drift = makeDrift(sc, rng(sc.seed ^ 0x5f3a));
  const period = 1000;
  const platform: Array<{ t: number; v: number }> = [];
  const epoch = Date.now();
  for (let t = 0; t <= sc.durationMs; t += period) {
    const truth = sc.motion(t);
    const sigma = sc.noiseM ?? 0;
    const dr = sc.drift ? drift(t, period / 1000) : { dLatM: 0, dLngM: 0 };
    const cosLat = Math.cos((truth.lat * Math.PI) / 180);
    pipe.pushFix(
      truth.lat + (dr.dLatM + (sigma ? (rand() * 2 - 1) * sigma : 0)) / 111_320,
      truth.lng + (dr.dLngM + (sigma ? (rand() * 2 - 1) * sigma : 0)) / (111_320 * cosLat),
      { accuracyM: 5, speedMps: truth.speed, headingDeg: truth.heading },
    );
    platform.push({ t, v: truth.speed });
    if (imu) pipe.pushImu(0, 0);
    jest.advanceTimersByTime(period);
  }
  await pipe.stop();
  const pubs = pipe.published();
  const ticks = drainTicks();
  const raw = drainRawFixes();
  const holds = drainHolds();

  const rows: Row[] = [];
  for (let i = 1; i < ticks.length; i += 1) {
    const a = ticks[i - 1];
    const b = ticks[i];
    const dtS = (b.tMs - a.tMs) / 1000;
    if (!(dtS > 0)) continue;
    const tA = a.tMs - epoch;
    const tB = b.tMs - epoch;
    const vTruth = sc.motion(tB).speed;
    const truthStepM = metersOf(sc.motion(tA), sc.motion(tB));
    const stepM = metersOf(b, a);
    // The gate as written in mapSimReal: max(truth speed * dt * 1.5, 4 m).
    const allowanceM = Math.max(vTruth * dtS * 1.5, 4);
    const excessM = stepM - allowanceM;
    const plat = platform.reduce((best, p) => (Math.abs(p.t - tB) < Math.abs(best.t - tB) ? p : best), platform[0]);
    // ARTIFICIAL: the published point moved much further than the rider really did.
    // LEGITIMATE: the rider really covered (most of) the step; any excess is the
    // allowance being tighter than real motion at that speed.
    const cls = stepM > truthStepM * 1.6 + 3 ? 'CATCH-UP' : 'legit';
    rows.push({
      tMs: tB,
      dtS: Math.round(dtS * 100) / 100,
      vTruth: Math.round(vTruth * 10) / 10,
      vPlatform: Math.round(plat.v * 10) / 10,
      vFilter: Math.round(b.speedMps * 10) / 10,
      fresh: Math.abs(plat.t - tB) <= 1,
      hold: b.held ? `held(${b.stillReason})` : b.stillReason === 'moving' ? '-' : `still:${b.stillReason}`,
      innovM: Math.round(b.innovM * 10) / 10,
      stepM: Math.round(stepM * 10) / 10,
      truthStepM: Math.round(truthStepM * 10) / 10,
      allowanceM: Math.round(allowanceM * 10) / 10,
      excessM: Math.round(excessM * 10) / 10,
      cls,
    });
  }
  const spoofs = pubs.filter((p) => p.spoofFlag).length;
  // Stop overshoot: how far the published point sits past the truth the moment the
  // rider has stopped (positive = ahead, negative = behind).
  const stopTick = rows.findIndex((r) => r.vTruth === 0);
  const stopErrM = stopTick > 0 ? rows[stopTick].stepM - rows[stopTick].truthStepM : null;
  return { rows, pubs, holds, spoofs, stopErrM };
}

describe('D1 G7 classification', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    setDebugTraceEnabled(true);
  });
  afterEach(() => {
    setDebugTraceEnabled(false);
    jest.useRealTimers();
  });

  it('prints the truth-vs-published table and classifies every failing step', async () => {
    const out: string[] = [];
    const summary: string[] = [];
    const verdict: Record<string, { on: number; off: number }> = {};
    for (const name of ['S3', 'S7']) {
      const sc = SINGLE.find((x) => x.name.startsWith(name))!;
      for (const imu of [true, false]) {
        for (const holdFix of [true, false]) {
          // eslint-disable-next-line no-await-in-loop -- deterministic, sequential
          const r = await run(sc, imu, holdFix);
          const tag = `${name} ${imu ? 'imu' : 'noimu'} holdFix=${holdFix ? 'on' : 'off'}`;
          out.push(`\n== ${tag} (${r.rows.length} ticks) ==`);
          out.push('t_ms   dt  vTruth vPlat vFilt fresh hold        innov  step  tStep allow excess cls');
          for (const x of r.rows) {
            if (x.tMs % 1000 > 1) continue; // one published tick per second
            out.push(
              `${String(x.tMs % 100000).padStart(5)} ${x.dtS.toFixed(1)} ${String(x.vTruth).padStart(6)} ${String(x.vPlatform).padStart(5)} ${String(x.vFilter).padStart(5)} ${x.fresh ? 'yes  ' : 'no   '} ${x.hold.padEnd(11)} ${String(x.innovM).padStart(5)} ${String(x.stepM).padStart(5)} ${String(x.truthStepM).padStart(5)} ${String(x.allowanceM).padStart(5)} ${String(x.excessM).padStart(6)} ${x.cls}`,
            );
          }
          const fails = r.rows.filter((x) => x.excessM > 0.05);
          const catchUps = fails.filter((x) => x.cls === 'CATCH-UP');
          const maxExcess = Math.max(0, ...r.rows.map((x) => x.excessM));
          summary.push(
            `${tag}: maxExcess=${maxExcess.toFixed(1)}m fails=${fails.length}/${r.rows.length} ` +
              `catchUps=${catchUps.length} maxStep=${Math.max(...r.rows.map((x) => x.stepM)).toFixed(1)} ` +
              `maxTruthStep=${Math.max(...r.rows.map((x) => x.truthStepM)).toFixed(1)} ` +
              `holdEvents=${r.holds.map((h) => h.kind.replace('hold-', '')).join(',') || 'none'} spoofs=${r.spoofs} stopDelta=${r.stopErrM ?? '-'}`,
          );
          // The documented, simulator-only truth criterion (spec D1): a published
          // step may not exceed what the rider actually covered, plus slack.
          const truthFails = r.rows.filter((x) => x.stepM > x.truthStepM * 1.5 + 4);
          summary.push(`   truthCriterionFails=${truthFails.length}` + (truthFails.length ? ` worst step=${Math.max(...truthFails.map((f) => f.stepM)).toFixed(1)}` : ''));
          const key = `${name} ${imu ? 'imu' : 'noimu'}`;
          verdict[key] = verdict[key] ?? { on: 0, off: 0 };
          verdict[key][holdFix ? 'on' : 'off'] = truthFails.length;
          if (catchUps.length) {
            const worst = catchUps.reduce((a, b) => (a.excessM > b.excessM ? a : b));
            summary.push(
              `   worst catch-up t=${worst.tMs % 100000} step=${worst.stepM}m truthStep=${worst.truthStepM}m ` +
                `vTruth=${worst.vTruth} vFilter=${worst.vFilter} innov=${worst.innovM} hold=${worst.hold}`,
            );
          }
        }
      }
    }
    // eslint-disable-next-line no-console -- the table is the D1 artifact
    console.log('\nD1 G7 per-tick\n' + out.join('\n') + '\n\nD1 G7 summary\n' + summary.join('\n'));
    expect(summary.length).toBeGreaterThanOrEqual(16); // 8 runs x (summary + criterion line)

    // The corrected gate: with holdFix ON no step may exceed what the rider
    // actually covered (truth-based, simulator-only). With it OFF the same
    // criterion must still catch the artificial catch-up, otherwise it proves
    // nothing.
    expect(Object.keys(verdict)).toHaveLength(4);
    for (const [, v] of Object.entries(verdict)) expect(v.on).toBe(0);
    for (const [k, v] of Object.entries(verdict)) if (k.startsWith('S3')) expect(v.off).toBeGreaterThan(0);
  });
});
