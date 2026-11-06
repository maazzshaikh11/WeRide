/**
 * motionTrack diagnosis (D1): feed TIMESTAMPED GROUND TRUTH (no tracking error)
 * and compare, at the SAME evaluation time, the input sample, the predicted
 * target and the rendered position. Isolates the motion model from the EKF so a
 * camera lag can be attributed to the chase rather than to the tracker.
 */
import { MotionTrack } from '../src/screens/map/nav/motionTrack';
import { T } from '../src/screens/map/mapTuning';

const M_LAT = 1 / 111_320;
const O = { lat: 18.52, lng: 73.85 };

type Motion = (tMs: number) => { m: number; speed: number };

const constant = (v: number): Motion => (t) => ({ m: (v * t) / 1000, speed: v });
const launch: Motion = (t) => {
  const s = t / 1000;
  const v = Math.min(15, 3 * s);
  return { m: s < 5 ? 1.5 * s * s : 37.5 + 15 * (s - 5), speed: v };
};
const brake: Motion = (t) => {
  const s = Math.min(10, t / 1000); // stops at 10 s and stays stopped
  if (s < 5) return { m: 15 * s, speed: 15 };
  const d = 75 + 15 * (s - 5) - 1.5 * (s - 5) ** 2;
  return { m: d, speed: Math.max(0, 15 - 3 * (s - 5)) };
};

interface Result { p50: number; p95: number; max: number; signedMean: number; ahead: number }

function evaluate(motion: Motion, opts: { delayMs?: number; jitterM?: number; factor?: number } = {}): Result {
  const track = new MotionTrack();
  const delay = opts.delayMs ?? 0;
  const errs: number[] = [];
  const start = Date.now();
  const now = (t: number) => start + t;

  for (let t = 0; t <= 20_000; t += 100) {
    // Sample at 1 Hz from a DELAYED input when requested (stale data).
    if (t % 1000 === 0) {
      const src = Math.max(0, t - delay);
      const truth = motion(src);
      const jitter = opts.jitterM ? ((t / 1000) % 2 === 0 ? opts.jitterM : -opts.jitterM) : 0;
      track.sample(
        { lat: O.lat + (truth.m + jitter) * M_LAT, lng: O.lng, speed: truth.speed, heading: 0 },
        now(t),
        { intervalMs: 1000, predMaxM: 50, factor: opts.factor },
      );
    }
    const shown = track.at(now(t));
    const truthNow = motion(t);
    errs.push((shown.lat - O.lat) * 111_320 - truthNow.m);
  }
  const abs = errs.map(Math.abs).sort((a, b) => a - b);
  const at = (q: number) => Math.round(abs[Math.min(abs.length - 1, Math.floor(abs.length * q))] * 10) / 10;
  return {
    p50: at(0.5),
    p95: at(0.95),
    max: Math.round(abs[abs.length - 1] * 10) / 10,
    signedMean: Math.round((errs.reduce((a, b) => a + b, 0) / errs.length) * 10) / 10,
    ahead: errs.filter((e) => e > 1).length,
  };
}

describe('motionTrack vs timestamped ground truth', () => {
  it('measures the chase error per scenario and the effect of the prediction factor', () => {
    const rows: string[] = [];
    const cases: Array<[string, Motion, { delayMs?: number; jitterM?: number }]> = [
      ['constant 12', constant(12), {}],
      ['launch 0->15', launch, {}],
      ['brake 15->0', brake, {}],
      ['constant 12, 500 ms stale', constant(12), { delayMs: 500 }],
      ['stopped + 5 m jitter', constant(0), { jitterM: 5 }],
    ];
    for (const [name, motion, opts] of cases) {
      for (const factor of [T.PRED_FACTOR, 1]) {
        const r = evaluate(motion, { ...opts, factor });
        rows.push(
          `${name.padEnd(26)} f=${factor}: p50=${r.p50} p95=${r.p95} max=${r.max} mean=${r.signedMean} ahead=${r.ahead}`,
        );
      }
    }
    // eslint-disable-next-line no-console -- the diagnosis is the artifact
    console.log('\nmotionTrack (metres vs truth, same evaluation time)\n' + rows.join('\n'));
    expect(rows).toHaveLength(10);
  });
});
