/**
 * Map simulator (spec section 7): deterministic scenarios, no device needed.
 *
 * M0 baseline: the scenarios run against the CURRENT follow writer
 * (sim/legacyFollow.ts). The numbers printed here are the "before" in
 * docs/map/MAP_REPORT.md and the reference M1+ must beat.
 */
import { ALL, GROUP, SINGLE } from '../src/screens/map/sim/scenarios';
import { formatTable, runAll } from '../src/screens/map/sim/run';

describe('map simulator', () => {
  it('single-rider scenarios produce the baseline table', () => {
    const rows = runAll(SINGLE);
    // eslint-disable-next-line no-console -- the baseline table is the artifact
    console.log('\n' + formatTable(rows));
    expect(rows).toHaveLength(SINGLE.length);
  });

  it('group scenarios produce the baseline table', () => {
    const rows = runAll(GROUP);
    // eslint-disable-next-line no-console -- the baseline table is the artifact
    console.log('\n' + formatTable(rows));
    expect(rows).toHaveLength(GROUP.length);
  });

  it('G1: the current writer never overlaps an animation', () => {
    for (const m of runAll(ALL)) expect(m.overlaps).toBe(0);
  });

  it('G2: a settled stationary rider produces no further camera writes', () => {
    const s4 = runAll(SINGLE).find((m) => m.name.startsWith('S4'));
    expect(s4?.restWritesAfterSettle).toBe(0);
  });

  it('G2: follow durations stay inside 400..1200 ms', () => {
    for (const m of runAll(ALL)) {
      expect(m.minDurationMs).toBeGreaterThanOrEqual(400);
      expect(m.maxDurationMs).toBeLessThanOrEqual(1200);
    }
  });

  it('is deterministic: the same scenario twice gives the same numbers', () => {
    expect(runAll(SINGLE)).toEqual(runAll(SINGLE));
  });
});
