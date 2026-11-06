/**
 * Scenario runner (spec section 7). Two writers can drive it:
 *   - `runScenario`  : the legacy follow writer over a modelled pipeline (M0).
 *   - the test harness: the REAL TrackingService output, via `metricsFrom`.
 * Metrics are shared so the two baselines are directly comparable.
 */
import { Fix, Metrics, Scenario, gauss, makeDrift, meters, offSegmentM, projectAlongM, rng } from './harness';
import { followDecision, freshFollow } from './legacyFollow';

export interface Write {
  t: number;
  centre: { lat: number; lng: number };
  heading: number;
  durationMs: number;
  trigger: string;
  /** Truth speed at the write (for the G4 jump allowance). */
  speed?: number;
}

export function metricsFrom(sc: Scenario, writes: Write[]): Metrics {
  let overlaps = 0;
  for (let i = 1; i < writes.length; i += 1) {
    if (writes[i].t < writes[i - 1].t + writes[i - 1].durationMs) overlaps += 1;
  }

  let maxHeadingRate = 0;
  for (let i = 1; i < writes.length; i += 1) {
    const dt = Math.max(1, writes[i].t - writes[i - 1].t) / 1000;
    const dh = Math.abs(((writes[i].heading - writes[i - 1].heading + 540) % 360) - 180);
    maxHeadingRate = Math.max(maxHeadingRate, dh / dt);
  }

  const lateral: number[] = [];
  if (sc.measureLateral && sc.route && sc.route.length >= 2) {
    for (const w of writes) {
      let best = Infinity;
      for (let i = 1; i < sc.route.length; i += 1) {
        best = Math.min(
          best,
          offSegmentM(
            w.centre,
            { lat: sc.route[i - 1][0], lng: sc.route[i - 1][1] },
            { lat: sc.route[i][0], lng: sc.route[i][1] },
          ),
        );
      }
      lateral.push(best);
    }
  }
  lateral.sort((a, b) => a - b);
  const p95 = lateral.length ? lateral[Math.min(lateral.length - 1, Math.floor(lateral.length * 0.95))] : 0;

  let maxJumpM = 0;
  // G4: a jump is only a jump beyond what the rider could have travelled
  // (speed x dt x 1.5 + 3 m). Distance alone flags a legitimate 6 s gap.
  let maxJumpExcessM = 0;
  for (let i = 1; i < writes.length; i += 1) {
    const d = meters(writes[i - 1].centre, writes[i].centre);
    maxJumpM = Math.max(maxJumpM, d);
    const dt = Math.max(0.001, (writes[i].t - writes[i - 1].t) / 1000);
    const v = Math.max(writes[i].speed ?? 0, writes[i - 1].speed ?? 0);
    maxJumpExcessM = Math.max(maxJumpExcessM, d - (v * dt * 1.5 + 3));
  }

  // Along-track error and capture events: the cross-track number alone is
  // flattering once a snap puts the puck on the road.
  const alongErr: number[] = [];
  let wrongRoadTicks = 0;
  let lateReleaseTicks = 0;
  let prevAlong = -Infinity;
  if (sc.route && sc.route.length >= 2) {
    for (const w of writes) {
      const shown = projectAlongM(sc.route, w.centre);
      const truthAlong = projectAlongM(sc.route, sc.motion(w.t));
      if (shown != null && truthAlong != null) alongErr.push(Math.abs(shown - truthAlong));
      let off = Infinity;
      for (let i = 1; i < sc.route.length; i += 1) {
        off = Math.min(off, offSegmentM(w.centre, { lat: sc.route[i - 1][0], lng: sc.route[i - 1][1] }, { lat: sc.route[i][0], lng: sc.route[i][1] }));
      }
      if (off > 15) wrongRoadTicks += 1; // drawn off the road: capture or no snap
      if (shown != null && shown - prevAlong < -10) lateReleaseTicks += 1;
      if (shown != null) prevAlong = shown;
    }
  }
  alongErr.sort((a, b) => a - b);
  const alongP95 = alongErr.length ? alongErr[Math.min(alongErr.length - 1, Math.floor(alongErr.length * 0.95))] : 0;

  const restWritesAfterSettle = sc.name.includes('stationary') ? writes.filter((w) => w.t > 5000).length : 0;
  const durations = writes.filter((w) => w.trigger !== 'intro-hold').map((w) => w.durationMs);

  return {
    name: sc.name,
    writes: writes.length,
    overlaps,
    followWrites: durations.length,
    minDurationMs: durations.length ? Math.min(...durations) : 0,
    maxDurationMs: durations.length ? Math.max(...durations) : 0,
    maxHeadingRate: Math.round(maxHeadingRate),
    // One decimal is enough for a gate comparison.
    p95LateralM: Math.round(p95 * 10) / 10,
    maxJumpM: Math.round(maxJumpM * 10) / 10,
    maxJumpExcessM: Math.round(Math.max(0, maxJumpExcessM) * 10) / 10,
    alongTrackP95M: Math.round(alongP95 * 10) / 10,
    wrongRoadTicks,
    lateReleaseTicks,
    restWritesAfterSettle,
    // Today the crew is painted at the raw sample rate: the step between samples.
    maxCrewStepM: Math.round(maxJumpM * 10) / 10,
  };
}

/** The M0 baseline: legacy writer over a modelled (smoothed) pipeline. */
export function runScenario(sc: Scenario): Metrics {
  const rand = rng(sc.seed);
  const drift = makeDrift(sc, rng(sc.seed ^ 0x5f3a));
  let state = freshFollow();
  let held: { lat: number; lng: number } | null = null;
  let smooth: { lat: number; lng: number } | null = null;
  const writes: Write[] = [];

  const publish = (fix: Fix, speed: number): { lat: number; lng: number } => {
    smooth = smooth
      ? { lat: smooth.lat + (fix.lat - smooth.lat) * 0.25, lng: smooth.lng + (fix.lng - smooth.lng) * 0.25 }
      : { lat: fix.lat, lng: fix.lng };
    const at = smooth;
    const still = speed < 0.7;
    if (held) {
      if (still && meters(held, at) <= 12) return held;
      held = null;
    }
    if (still) held = { lat: at.lat, lng: at.lng };
    return { lat: at.lat, lng: at.lng };
  };

  // eslint-disable-next-line no-console -- the baseline table is the artifact
  void 0;
  const period = Math.max(1, Math.round(1000 / sc.hz));
  for (let t = 0; t <= sc.durationMs; t += period) {
    const jitter = sc.jitterMs ? (rand() - 0.5) * 2 * sc.jitterMs : 0;
    const at = Math.max(0, Math.round(t + jitter));
    if (sc.dropouts?.some(([a, b]) => at >= a && at < b)) continue;
    if (sc.loss && rand() < sc.loss) continue;

    const truth = sc.motion(at);
    const sigma = sc.noiseM ?? 0;
    const dr = sc.drift ? drift(at, period / 1000) : { dLatM: 0, dLngM: 0 };
    const cosLat = Math.cos((truth.lat * Math.PI) / 180);
    const lat = truth.lat + (dr.dLatM + (sigma ? gauss(rand) * sigma : 0)) / 111_320;
    const lng = truth.lng + (dr.dLngM + (sigma ? gauss(rand) * sigma : 0)) / (111_320 * cosLat);
    const jumped =
      sc.jumpAt && Math.abs(at - sc.jumpAt.tMs) < period / 2
        ? { lat: lat + sc.jumpAt.offsetM / 111_320, lng }
        : null;
    const fix: Fix = { t: at, lat: jumped?.lat ?? lat, lng, speed: truth.speed, heading: truth.heading };

    const published = publish(fix, truth.speed);
    const d = followDecision(state, { ...fix, ...published }, at);
    state = d.state;
    if (d.write) {
      writes.push({
        t: at,
        centre: published,
        heading: truth.heading,
        durationMs: d.write.durationMs,
        trigger: d.write.trigger,
        speed: truth.speed,
      });
    }
  }

  return metricsFrom(sc, writes);
}

export function runAll(scenarios: Scenario[]): Metrics[] {
  return scenarios.map(runScenario);
}

export function formatTable(rows: Metrics[]): string {
  const head = 'scenario,writes,overlaps,minMs,maxMs,headDps,p95LatM,alongP95M,wrongRoad,lateRel,maxJumpM,jumpExcessM,restWrites';
  return [
    head,
    ...rows.map((m) =>
      [m.name, m.writes, m.overlaps, m.minDurationMs, m.maxDurationMs, m.maxHeadingRate, m.p95LateralM, m.alongTrackP95M, m.wrongRoadTicks, m.lateReleaseTicks, m.maxJumpM, m.maxJumpExcessM, m.restWritesAfterSettle].join(','),
    ),
  ].join('\n');
}
