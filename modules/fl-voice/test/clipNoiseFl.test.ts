/**
 * Cost of the shipped privacy step (clip to L2 norm 1, then Gaussian noise) on
 * the same non-IID set-up as fedproxVsFedavg.test.ts, FedProx mu = 0.01.
 * `Math.random` is seeded per run because `DpMasking` draws its noise from it.
 *
 * Reproduce: npx jest test/clipNoiseFl.test.ts --silent=false
 */
import { DpMasking } from '../src/fl/dpMasking';
import { FedProxTrainer } from '../src/fl/fedprox';
import { LinearModel } from '../src/fl/linearModel';
import type { FlSample } from '../src/fl/flDataStore';

const FEATURES = 5;
const PARAMS = FEATURES + 1; // weights + bias
const CLIENTS = 5;

function seeded(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1103515245 + 12345) % 2147483648;
    return s / 2147483648;
  };
}

/** Non-IID: each client only ever sees one slice of feature 0 (its own "region"). */
function clientSamples(clientIndex: number, n: number): FlSample[] {
  const rnd = seeded(1000 + clientIndex * 17);
  const lo = clientIndex / CLIENTS;
  const hi = (clientIndex + 1) / CLIENTS;
  const out: FlSample[] = [];
  for (let i = 0; i < n; i++) {
    const f = new Float32Array(FEATURES).map(() => rnd());
    f[0] = lo + (hi - lo) * f[0];
    // ground truth the clients share, but they only observe their own x0 band
    const y = 0.8 * f[0] + 0.5 * f[1] - 0.3 * f[2] + 0.2 * f[3];
    out.push({ features: f, label: y });
  }
  return out;
}

/** Uniform evaluation set covering every client region. */
function testSet(n: number): FlSample[] {
  const rnd = seeded(999);
  const out: FlSample[] = [];
  for (let i = 0; i < n; i++) {
    const f = new Float32Array(FEATURES).map(() => rnd());
    out.push({ features: f, label: 0.8 * f[0] + 0.5 * f[1] - 0.3 * f[2] + 0.2 * f[3] });
  }
  return out;
}

function mse(model: LinearModel, samples: FlSample[]) {
  let s = 0;
  for (const x of samples) {
    const e = model.forward(x.features) - x.label;
    s += e * e;
  }
  return s / samples.length;
}

const ROUNDS = 20;
const SEEDS = 30;

/** Test error after 20 rounds, and how many client updates the clip changed. */
function run(mask: DpMasking | null, seed: number) {
  const clients = Array.from({ length: CLIENTS }, (_, i) => clientSamples(i, 120));
  const global = new Float32Array(PARAMS).map((_, i) => ((i * 37) % 11) / 100 - 0.05);
  const rnd = seeded(seed * 7919);
  const spy = jest.spyOn(Math, 'random').mockImplementation(rnd);
  let clipped = 0;
  try {
    for (let round = 0; round < ROUNDS; round++) {
      const sum = new Float32Array(PARAMS);
      for (const samples of clients) {
        const model = new LinearModel({ featureCount: FEATURES });
        model.setWeights(global);
        const r = new FedProxTrainer({ epochs: 3, learningRate: 0.1, mu: 0.01, batchSize: 8 }).train(model, global, samples);
        const delta = new Float32Array(PARAMS).map((_, i) => r.weights[i] - global[i]);
        if (Math.hypot(...delta) > 1) clipped++;
        const sent = mask ? mask.apply(delta) : delta;
        for (let i = 0; i < PARAMS; i++) sum[i] += sent[i] / CLIENTS;
      }
      for (let i = 0; i < PARAMS; i++) global[i] += sum[i];
    }
  } finally {
    spy.mockRestore();
  }
  const probe = new LinearModel({ featureCount: FEATURES });
  probe.setWeights(global);
  return { mse: mse(probe, testSet(600)), clipped };
}

describe('federated learning with clipping and noise', () => {
  it('reports the error cost of the noise level', () => {
    const base = run(null, 1).mse;
    const rows = [0.01, 0.05, 0.1].map((noiseStd) => {
      const r = Array.from({ length: SEEDS }, (_, s) => run(new DpMasking({ maxNorm: 1, noiseStd }), s + 1));
      const mean = r.reduce((a, x) => a + x.mse, 0) / SEEDS;
      const sd = Math.sqrt(r.reduce((a, x) => a + (x.mse - mean) ** 2, 0) / (SEEDS - 1));
      return { noiseStd, mse: +mean.toFixed(5), sd: +sd.toFixed(5), clipped: r.reduce((a, x) => a + x.clipped, 0) };
    });
    // eslint-disable-next-line no-console
    console.log('FL_CLIP_NOISE ' + JSON.stringify({ base: +base.toFixed(5), rows }));
    expect(rows[0].mse).toBeLessThan(base * 1.5);
    expect(rows[2].mse).toBeGreaterThan(rows[0].mse);
  }, 120000);
});
