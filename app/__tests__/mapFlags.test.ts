/** B: Safe Mode (s1) and the 60 s breaker (s3). */
import { breakerLog, disableFlag, flag, guarded, isSafeMode, setSafeMode } from '../src/config/mapFlags';

describe('map flags safety nets', () => {
  afterEach(() => {
    setSafeMode(false);
    jest.useRealTimers();
  });

  it('s1: Safe Mode switches every POST-M1 flag off and keeps the M1 camera on', () => {
    setSafeMode(true);
    expect(isSafeMode()).toBe(true);
    expect(flag('camera.controller')).toBe(true);
    expect(flag('camera.compass')).toBe(true);
    for (const f of ['nav.pipeline', 'crew.motion', 'own.overlayMarker', 'search.provider', 'tracking.holdFix', 'nav.zoom', 'nav.voice'] as const) {
      expect(flag(f)).toBe(false);
    }
    setSafeMode(false);
    // Turning it off restores the declared defaults.
    expect(flag('nav.pipeline')).toBe(true); // wired in C4/A2
    expect(flag('nav.voice')).toBe(true); // built; audible check is a device item
    expect(flag('search.savedPlaces')).toBe(false); // genuinely not built
  });

  it('s3: three exceptions inside 60 s disable the flag and log one line', () => {
    jest.useFakeTimers();
    const before = breakerLog.length;
    const boom = (): never => {
      throw new Error('boom');
    };
    // Use a flag that is ON, so guarded actually runs.
    expect(flag('camera.compass')).toBe(true);
    guarded('camera.compass', boom, false);
    guarded('camera.compass', boom, false);
    expect(flag('camera.compass')).toBe(true);
    guarded('camera.compass', boom, false);
    expect(flag('camera.compass')).toBe(false);
    expect(breakerLog.length).toBe(before + 1);
    expect(breakerLog.at(-1)).toContain('camera.compass');
    expect(breakerLog.at(-1)).toContain('breaker');
  });

  it('s3: exceptions spread beyond 60 s do not trip the breaker', () => {
    jest.useFakeTimers();
    disableFlag('camera.compass', 'reset for the test');
    // camera.compass is disabled now; use another ON flag.
    const boom = (): never => {
      throw new Error('boom');
    };
    guarded('camera.controller', boom, false);
    jest.advanceTimersByTime(61_000);
    guarded('camera.controller', boom, false);
    jest.advanceTimersByTime(61_000);
    guarded('camera.controller', boom, false);
    expect(flag('camera.controller')).toBe(true); // never 3 inside one window
  });
});
