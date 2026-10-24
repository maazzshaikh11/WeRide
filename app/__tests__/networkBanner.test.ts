import { nextNetworkBanner, NetworkTracker } from '../src/utils/networkBanner';

const start: NetworkTracker = { everConnected: false, prev: null };
const run = (seq: boolean[]) => {
  let t = start;
  return seq.map((c) => {
    const r = nextNetworkBanner(t, c);
    t = r.tracker;
    return r.banner;
  });
};

describe('nextNetworkBanner', () => {
  it('the first connect after mount (false → true) is NOT a recovery', () => {
    expect(run([false, true])).toEqual([null, null]);
  });
  it('starting connected shows nothing', () => {
    expect(run([true])).toEqual([null]);
  });
  it('a real drop shows "lost", and coming back shows "recovered"', () => {
    expect(run([false, true, false, true])).toEqual([null, null, 'lost', 'recovered']);
  });
  it('never connected and still offline shows nothing', () => {
    expect(run([false, false, false])).toEqual([null, null, null]);
  });
  it('repeated drops and recoveries keep announcing', () => {
    expect(run([true, false, true, false, true])).toEqual([null, 'lost', 'recovered', 'lost', 'recovered']);
  });
});

describe('the banner needs a real outage, not a socket blip', () => {
  const runWith = (seq: boolean[], fresh: boolean[]) => {
    let t = start;
    return seq.map((c, i) => {
      const r = nextNetworkBanner(t, c, fresh[i]);
      t = r.tracker;
      return r.banner;
    });
  };

  it('a dropped socket while the position still flows shows nothing', () => {
    expect(runWith([true, false], [true, true])).toEqual([null, null]);
  });

  it('a dropped socket with a stale position shows "lost"', () => {
    expect(runWith([true, false], [true, false])).toEqual([null, 'lost']);
  });

  it('coming back while the position flows again shows "recovered"', () => {
    expect(runWith([true, false, true], [true, false, true])).toEqual([null, 'lost', 'recovered']);
  });
});
