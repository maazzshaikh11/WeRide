import { FixConsensus, MAX_USABLE_ACCURACY_M } from '../src/fixConsensus';

const M_PER_DEG = 111320;
/** Metres east/north of (0,0) for a small delta in degrees. */
const north = (m: number) => m / M_PER_DEG;

describe('FixConsensus', () => {
  test('accepts a normal fix', () => {
    const c = new FixConsensus();
    expect(c.push(19.0, 72.0, 8)).toBe('accept');
    expect(c.push(19.0001, 72.0, 8)).toBe('accept');
  });

  test('ignores a fix whose accuracy is hopeless (a network fix is not a measurement)', () => {
    const c = new FixConsensus();
    expect(c.push(19.0, 72.0, 8)).toBe('accept');
    expect(c.push(19.5, 72.5, MAX_USABLE_ACCURACY_M + 1)).toBe('unusable');
    // The unusable fix must not enter the track.
    expect(c.consensus?.lat).toBeCloseTo(19.0, 6);
  });

  test('rejects a lone outlier (a spoofed position) but keeps the track', () => {
    const c = new FixConsensus();
    c.push(19.0, 72.0, 8);
    c.push(19.0001, 72.0, 8);
    c.push(19.0002, 72.0, 8);

    expect(c.push(19.02, 72.0, 5)).toBe('outlier');
    // The consensus still sits on the real track.
    expect(c.consensus?.lat).toBeCloseTo(19.0001, 4);
  });

  test('a rider moving faster than the outlier tolerance is not called a spoof', () => {
    const c = new FixConsensus();
    // 20 m/s: 20 m per fix — still far below the 60 m outlier tolerance.
    for (let i = 0; i < 5; i++) c.push(19.0 + i * north(20), 72.0, 8);
    expect(c.push(19.0 + 5 * north(20), 72.0, 8)).toBe('accept');
  });

  test('detects that the filter has drifted away from the rider track', () => {
    const c = new FixConsensus();
    c.push(19.0, 72.0, 8);
    c.push(19.0001, 72.0, 8);
    c.push(19.0002, 72.0, 8);

    // The filter is still 300 m back where the ride started.
    expect(c.isFilterDrifted(19.0 - 0.0027, 72.0)).toBe(true);
    // Once the filter sits on the track it is no longer drifted.
    expect(c.isFilterDrifted(19.0002, 72.0)).toBe(false);
  });

  test('has no consensus before the first accepted fix', () => {
    const c = new FixConsensus();
    expect(c.consensus).toBeNull();
    expect(c.isFilterDrifted(19.0, 72.0)).toBe(false);
  });

  test('a stationary GPS snap self-heals: 4 outliers reset the track and the next fix is trusted', () => {
    const c = new FixConsensus();
    c.push(19.0, 72.0, 8);
    c.push(19.0 + north(2), 72.0, 8);
    c.push(19.0 + north(4), 72.0, 8); // parked, quiet
    const snappedLat = 19.0 + north(120);
    for (let i = 0; i < 3; i++) expect(c.push(snappedLat, 72.0, 8)).toBe('outlier');
    // The 4th consecutive outlier is the evidence that the track itself is stale — trust it.
    expect(c.push(snappedLat, 72.0, 8)).toBe('accept');
    // The track now follows the rider: the very next quiet fix is accepted too.
    expect(c.push(19.0 + north(121), 72.0, 8)).toBe('accept');
  });

  test('two isolated outliers do NOT reset the track (the spoof shield keeps working)', () => {
    const c = new FixConsensus();
    c.push(19.0, 72.0, 8);
    c.push(19.0 + north(2), 72.0, 8);
    c.push(19.0 + north(4), 72.0, 8);
    expect(c.push(19.0 + north(120), 72.0, 8)).toBe('outlier');
    expect(c.push(19.0 + north(4.0001), 72.0, 8)).toBe('accept'); // back in the fold, streak cleared
    // Three more outliers: only a cleared streak keeps rejecting all of them
    // (a stale one would reach the reset count on the third).
    for (let i = 0; i < 3; i++) expect(c.push(19.0 + north(120), 72.0, 8)).toBe('outlier');
  });

  test('after a long gap in fixes the new fix starts a new track (a tunnel is not a spoof)', () => {
    const c = new FixConsensus();
    c.push(19.0, 72.0, 8);
    c.push(19.0001, 72.0, 8);

    // 30 s later the rider is 500 m further on (tunnel / app in background).
    const now = Date.now();
    const spy = jest.spyOn(Date, 'now').mockReturnValue(now + 30_000);
    expect(c.push(19.0045, 72.0, 8)).toBe('accept');
    spy.mockRestore();
  });
});
