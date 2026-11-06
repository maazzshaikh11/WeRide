/**
 * Scenario runner (spec section 7). Feeds 1 Hz fixes (with jitter, loss, dropouts
 * and gaussian noise) through a camera writer and reports gate-shaped numbers.
 *
 * M0 runs the legacy writer to capture the baseline; M1+ swaps in the real
 * camera controller — the metrics stay the same on purpose.
 */
import { CameraRecorder, Fix, Metrics, Scenario, gauss, meters, offSegmentM, rng } from './harness';
import { followDecision, freshFollow, FollowState } from './legacyFollow';

const TICK_MS = 16; // frame step between fixes (displayed position changes only on writes)

export function runScenario(sc: Scenario): Metrics {
  const rand = rng(sc.seed);
  const rec = new CameraRecorder();
  let state: FollowState = freshFollow();

  const writes: Array<{ t: number; centre: { lat: number; lng: number }; heading: number; durationMs: number; trigger: string }> = [];
  let held: { lat: number; lng: number } | null = null;
  // The EKF smooths before the hold judges anything; without this the model
  // would release on raw 5 m jitter, which the real tracker never sees.
  let smooth: { lat: number; lng: number } | null = null;

  /** The stationary hold, mirrored from trackingService (freeze while still). */
  const publish = (fix: Fix, speed: number): { lat: number; lng: number } => {
    smooth = smooth ? { lat: smooth.lat + (fix.lat - smooth.lat) * 0.25, lng: smooth.lng + (fix.lng - smooth.lng) * 0.25 } : { lat: fix.lat, lng: fix.lng };
    const at = smooth;
    const still = speed < 0.7;
    if (held) {
      if (still && meters(held, at) <= 12) return held;
      held = null;
    }
    if (still) held = { lat: at.lat, lng: at.lng };
    return { lat: at.lat, lng: at.lng };
  };

  const stepMs = 1000 / sc.hz;
  const period = Math.max(1, Math.round(stepMs));
  for (let t = 0; t <= sc.durationMs; t += period) {
    const jitter = sc.jitterMs ? (rand() - 0.5) * 2 * sc.jitterMs : 0;
    const at = Math.max(0, Math.round(t + jitter));
    if (sc.dropouts?.some(([a, b]) => at >= a && at < b)) continue;
    if (sc.loss && rand() < sc.loss) continue;

    const truth = sc.motion(at);
    const sigma = sc.noiseM ?? 0;
    const lat = truth.lat + (sigma ? (gauss(rand) * sigma) / 111_320 : 0);
    const lng =
      truth.lng + (sigma ? (gauss(rand) * sigma) / (111_320 * Math.cos((truth.lat * Math.PI) / 180)) : 0);
    const jumped =
      sc.jumpAt && Math.abs(at - sc.jumpAt.tMs) < period / 2
        ? { lat: lat + sc.jumpAt.offsetM / 111_320, lng }
        : null;
    const fix: Fix = { t: at, lat: jumped?.lat ?? lat, lng, speed: truth.speed, heading: truth.heading };

    // The camera follows the PUBLISHED fix, and the tracker's stationary hold
    // freezes that fix at rest (trackingService STILL_SPEED_MPS / STILL_RADIUS_M).
    // Without this stage the baseline would measure raw jitter the app never shows.
    const published = publish(fix, truth.speed);
    const d = followDecision(state, { ...fix, ...published }, at);
    state = d.state;
    if (d.write) {
      rec.record({ t: at, mode: d.write.mode, durationMs: d.write.durationMs, center: [published.lng, published.lat], trigger: d.write.trigger });
      writes.push({ t: at, centre: published, heading: truth.heading, durationMs: d.write.durationMs, trigger: d.write.trigger });
    }
  }

  // G1: a write that lands inside the previous animation window.
  let overlaps = 0;
  for (let i = 1; i < writes.length; i += 1) {
    if (writes[i].t < writes[i - 1].t + writes[i - 1].durationMs) overlaps += 1;
  }

  // G3: heading rate between writes.
  let maxHeadingRate = 0;
  for (let i = 1; i < writes.length; i += 1) {
    const dt = Math.max(1, writes[i].t - writes[i - 1].t) / 1000;
    const dh = Math.abs(((writes[i].heading - writes[i - 1].heading + 540) % 360) - 180);
    maxHeadingRate = Math.max(maxHeadingRate, dh / dt);
  }

  // G4: lateral error of the DISPLAYED position against the truth route.
  const lateral: number[] = [];
  if (sc.measureLateral && sc.route && sc.route.length >= 2) {
    for (const w of writes) {
      let best = Infinity;
      for (let i = 1; i < sc.route.length; i += 1) {
        best = Math.min(best, offSegmentM(w.centre, { lat: sc.route[i - 1][0], lng: sc.route[i - 1][1] }, { lat: sc.route[i][0], lng: sc.route[i][1] }));
      }
      lateral.push(best);
    }
  }
  lateral.sort((a, b) => a - b);
  const p95 = lateral.length ? lateral[Math.min(lateral.length - 1, Math.floor(lateral.length * 0.95))] : 0;

  // G4/G9: worst jump of the displayed position between consecutive writes.
  let maxJumpM = 0;
  for (let i = 1; i < writes.length; i += 1) {
    maxJumpM = Math.max(maxJumpM, meters(writes[i - 1].centre, writes[i].centre));
  }

  // G2/S4: a settled camera at rest must not write again.
  const restWritesAfterSettle = sc.name.includes('stationary')
    ? writes.filter((w) => w.t > 5000).length
    : 0;

  const follow = writes.filter((w) => w.trigger !== 'intro-hold');
  const durations = follow.map((w) => w.durationMs);

  return {
    name: sc.name,
    writes: writes.length,
    overlaps,
    followWrites: follow.length,
    minDurationMs: durations.length ? Math.min(...durations) : 0,
    maxDurationMs: durations.length ? Math.max(...durations) : 0,
    maxHeadingRate: Math.round(maxHeadingRate),
    p95LateralM: Math.round(p95 * 10) / 10,
    maxJumpM: Math.round(maxJumpM * 10) / 10,
    restWritesAfterSettle,
    // Today the crew is painted at the raw sample rate: the step between samples.
    maxCrewStepM: Math.round(maxJumpM * 10) / 10,
  };
}

export function runAll(scenarios: Scenario[]): Metrics[] {
  return scenarios.map(runScenario);
}

export function formatTable(rows: Metrics[]): string {
  const head = 'scenario,writes,overlaps,minMs,maxMs,headDps,p95LatM,maxJumpM,restWrites,crewStepM';
  return [head, ...rows.map((m) => [m.name, m.writes, m.overlaps, m.minDurationMs, m.maxDurationMs, m.maxHeadingRate, m.p95LateralM, m.maxJumpM, m.restWritesAfterSettle, m.maxCrewStepM].join(','))].join('\n');
}
