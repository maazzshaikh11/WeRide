/**
 * Comparison: FedProx (mu > 0) vs FedAvg (mu = 0) under non-IID client data.
 *
 * Uses the shipped `FedProxTrainer` and `LinearModel` unchanged; the server-side
 * aggregation is the weighted-mean rule implemented in
 * `modules/routing-eta/server/fedopt.js:84-95` (FedAvg / FedOpt-MVP), reproduced
 * here in five lines because the server package is ESM outside this tsconfig.
 *
 * Reproduce: npx jest test/fedproxVsFedavg.test.ts --silent=false
 */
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

function runFederated(mu: number, rounds: number, seed: number, epochs = 3, perClient = 120) {
  const clients = Array.from({ length: CLIENTS }, (_, i) => clientSamples(i, perClient));
  const test = testSet(600);
  // deterministic global init
  const init = new Float32Array(PARAMS).map((_, i) => ((i * 37) % 11) / 100 - 0.05);
  const global = new Float32Array(init);

  const curve: number[] = [];
  for (let round = 1; round <= rounds; round++) {
    const deltas: { delta: Float32Array; weight: number }[] = [];
    for (const samples of clients) {
      const model = new LinearModel({ featureCount: FEATURES });
      model.setWeights(global);
      const trainer = new FedProxTrainer({ epochs, learningRate: 0.1, mu, batchSize: 8 });
      const result = trainer.train(model, global, samples);
      const delta = new Float32Array(PARAMS);
      for (let i = 0; i < PARAMS; i++) delta[i] = result.weights[i] - global[i];
      deltas.push({ delta, weight: result.sampleCount });
    }
    // fedopt.js: weighted mean by sample_count, global += lr * avgDelta
    const total = deltas.reduce((a, d) => a + d.weight, 0);
    for (let i = 0; i < PARAMS; i++) {
      let avg = 0;
      for (const d of deltas) avg += d.delta[i] * (d.weight / total);
      global[i] += 1.0 * avg;
    }
    const probe = new LinearModel({ featureCount: FEATURES });
    probe.setWeights(global);
    curve.push(mse(probe, test));
  }
  return curve;
}

describe('FedProx vs FedAvg (mu = 0) on non-IID data', () => {
  it('compares convergence over 20 rounds', () => {
    const ROUNDS = 20;
    const fedavg = runFederated(0.0, ROUNDS, 1); // FedAvg: no proximal term
    const fedprox = runFederated(0.01, ROUNDS, 1); // shipped default mu
    const fedproxStr = runFederated(0.1, ROUNDS, 1); // strong proximal
    const at = (c: number[], r: number) => +c[r - 1].toFixed(5);
    const table = {
      rounds: ROUNDS,
      clients: CLIENTS,
      localEpochs: 3,
      fedAvg_mu0: [1, 5, 10, 15, 20].map((r) => ({ round: r, mse: at(fedavg, r) })),
      fedProx_mu001: [1, 5, 10, 15, 20].map((r) => ({ round: r, mse: at(fedprox, r) })),
      fedProx_mu01: [1, 5, 10, 15, 20].map((r) => ({ round: r, mse: at(fedproxStr, r) })),
      finalMse: { fedAvg: at(fedavg, ROUNDS), fedProx001: at(fedprox, ROUNDS), fedProx01: at(fedproxStr, ROUNDS) },
    };
    console.log('FEDPROX_VS_FEDAVG ' + JSON.stringify(table));

    // Stress regime (the case FedProx is designed for): many local epochs on
    // few samples per client => each client's local optimum drifts far apart.
    for (const cfg of [{ epochs: 10, per: 40 }, { epochs: 20, per: 25 }]) {
      const a = runFederated(0.0, ROUNDS, 1, cfg.epochs, cfg.per);
      const b = runFederated(0.01, ROUNDS, 1, cfg.epochs, cfg.per);
      console.log(
        'FEDPROX_STRESS ' +
          JSON.stringify({
            localEpochs: cfg.epochs,
            samplesPerClient: cfg.per,
            fedAvg: [1, 5, 10, 15, 20].map((r) => ({ round: r, mse: at(a, r) })),
            fedProx001: [1, 5, 10, 15, 20].map((r) => ({ round: r, mse: at(b, r) })),
            finalMse: { fedAvg: at(a, ROUNDS), fedProx001: at(b, ROUNDS) },
          })
      );
    }
    expect(fedavg.every(Number.isFinite)).toBe(true);
    expect(fedprox.every(Number.isFinite)).toBe(true);
  }, 120000);
});
