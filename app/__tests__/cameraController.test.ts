/**
 * Camera controller unit tests (M1.1): single-flight, dead-band ownership,
 * follow motion and padding. No React, no map — a fake clock and a recorder.
 */
import { CameraController, followPadding } from '../src/screens/map/camera/cameraController';
import { T } from '../src/screens/map/mapTuning';

type Rec = { t: number; trigger: string; mode?: string; duration?: number; padding?: Record<string, number>; heading?: number; center?: number[]; zoom?: number; pitch?: number };

function make(now = { t: 0 }) {
  const recs: Rec[] = [];
  const c = new CameraController({
    now: () => now.t,
    height: 800,
    write: (stop, trigger) => {
      const p = stop.padding as Record<string, number> | undefined;
      recs.push({ t: now.t, trigger, mode: stop.animationMode, duration: stop.animationDuration, padding: p, heading: stop.heading, center: stop.centerCoordinate, zoom: stop.zoomLevel, pitch: stop.pitch });
    },
  });
  return { c, recs, now };
}

const fix = (lat: number, lng: number, heading = 0) => ({ lat, lng, heading });

describe('CameraController', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
  });

  it('re-entry is easeTo/REENTRY_MS, steady follow is linearTo with the real gap', () => {
    const { c, recs, now } = make();
    c.follow(fix(18.52, 73.85));
    expect(recs[0]).toMatchObject({ trigger: 'follow-resume', mode: 'easeTo', duration: T.REENTRY_MS });
    now.t += 1000;
    c.follow(fix(18.5201, 73.85));
    // busyUntil adds a 50 ms slack, so the animation ends one slack before the
    // next fix; otherwise every other tick would be skipped.
    expect(recs[1]).toMatchObject({ trigger: 'follow', mode: 'linearTo', duration: 950 });
  });

  it('clamps the gap to FOLLOW_DT_MIN/MAX', () => {
    const { c, recs, now } = make();
    c.follow(fix(18.52, 73.85));
    now.t += 60_000;
    c.follow(fix(18.521, 73.85));
    expect(recs.at(-1)?.duration).toBe(T.FOLLOW_DT_MAX_MS - 50);
  });

  it('does not write at rest (dead-band)', () => {
    const { c, recs, now } = make();
    c.follow(fix(18.52, 73.85));
    const n = recs.length;
    now.t += 1000;
    expect(c.follow(fix(18.52, 73.85))).toBe(false);
    expect(recs).toHaveLength(n);
  });

  it('a mode change clears the dead-band so follow re-snaps', () => {
    const { c, recs, now } = make();
    c.follow(fix(18.52, 73.85));
    now.t += 1000;
    c.move({ centerCoordinate: [73.85, 18.52], zoomLevel: 15 }, { mode: 'GROUP_FIT', trigger: 'group' });
    now.t += 8000;
    expect(c.follow(fix(18.52, 73.85))).toBe(true);
    expect(recs.at(-1)).toMatchObject({ trigger: 'follow-resume', mode: 'easeTo' });
  });

  it('never overlaps an animation: a move inside the window is deferred, not dropped', () => {
    const { c, recs, now } = make();
    c.move({ animationDuration: 1000 }, { mode: 'GROUP_FIT', trigger: 'group' });
    expect(recs).toHaveLength(1);
    now.t += 300;
    c.move({ animationDuration: 600 }, { mode: 'SOS_FOCUS', trigger: 'sos' });
    expect(recs).toHaveLength(1); // deferred
    now.t += 1000;
    jest.advanceTimersByTime(800); // the deferred stop flushes when the first animation ends
    expect(recs).toHaveLength(2);
    expect(recs[1].trigger).toBe('sos');
    // The deferral waited out the first animation.
    expect(recs[1].t).toBeGreaterThanOrEqual(recs[0].t + 1000);
  });

  it('pads FOLLOW to the lower third and everything else to zero', () => {
    const { c, recs, now } = make();
    c.follow(fix(18.52, 73.85));
    expect(recs[0].padding).toEqual(followPadding(800));
    // Puck at 45% of the viewport: bottom padding = height x (1 - 2 x ratio).
    expect(followPadding(800).paddingBottom).toBe(Math.round(800 * (1 - 2 * T.FOLLOW_CENTER_Y_RATIO)));
    now.t += 1000; // let the follow animation finish
    c.move({ animationDuration: 500 }, { mode: 'OVERVIEW', trigger: 'fit' });
    expect(recs[1].padding).toEqual({ paddingTop: 0, paddingRight: 0, paddingBottom: 0, paddingLeft: 0 });
  });

  it('centers the rider with a local, flat view in mini screen and restores normal follow', () => {
    const { c, recs, now } = make();
    c.follow(fix(18.52, 73.85, 45), true);
    expect(recs[0]).toMatchObject({ center: [73.85, 18.52], zoom: 16, pitch: 0, heading: 45, padding: { paddingTop: 0, paddingBottom: 0, paddingLeft: 0, paddingRight: 0 } });
    now.t += 1000;
    c.reset();
    c.follow(fix(18.52, 73.85, 45));
    expect(recs[1]).toMatchObject({ padding: followPadding(800), pitch: T.FOLLOW_PITCH });
  });

  it('passes the heading through unchanged (no unwrap, no spin at 359 -> 1)', () => {
    const { c, recs, now } = make();
    c.follow(fix(18.52, 73.85, 359));
    now.t += 1000;
    c.follow(fix(18.5202, 73.85, 1));
    expect(recs.at(-1)?.heading).toBe(1);
  });

  it('G1: interleaved moves and follows never overlap', () => {
    const { c, recs, now } = make();
    for (let i = 0; i < 40; i += 1) {
      now.t += 250;
      if (i % 7 === 0) c.move({ animationDuration: 900 }, { mode: 'GROUP_FIT', trigger: 'group' });
      else c.follow(fix(18.52 + i * 0.0002, 73.85));
      jest.advanceTimersByTime(250);
    }
    for (let i = 1; i < recs.length; i += 1) {
      expect(recs[i].t).toBeGreaterThanOrEqual(recs[i - 1].t + (recs[i - 1].duration ?? 0));
    }
  });

  it('M1.2b: GROUP during an in-flight follow write runs after busyUntil, never dropped', () => {
    const { c, recs, now } = make();
    c.follow(fix(18.52, 73.85)); // easeTo 700, busyUntil = 750
    expect(recs).toHaveLength(1);

    now.t += 200; // still animating
    c.move({ animationDuration: 600, zoomLevel: 15 }, { mode: 'GROUP_FIT', trigger: 'group' });
    expect(recs).toHaveLength(1); // deferred, not dropped

    // A follow tick that lands while GROUP is pending must not replace it.
    now.t += 100;
    c.follow(fix(18.521, 73.85));
    expect(recs).toHaveLength(1);

    now.t += 600;
    jest.advanceTimersByTime(800); // the animation window closes
    expect(recs).toHaveLength(2);
    expect(recs[1].trigger).toBe('group');
    expect(recs[1].t).toBeGreaterThanOrEqual(recs[0].t + 750);
  });

  it('M1.2b: a pending user move outranks a queued follow', () => {
    const { c, recs, now } = make();
    c.move({ animationDuration: 1000 }, { mode: 'GROUP_FIT', trigger: 'group' });
    now.t += 100;
    c.move({ animationDuration: 500 }, { mode: 'SOS_FOCUS', trigger: 'sos' });
    now.t += 100;
    c.move({ animationDuration: 500 }, { mode: 'OVERVIEW', trigger: 'fit' });
    now.t += 1000;
    jest.advanceTimersByTime(1200);
    // Latest user move wins the slot.
    expect(recs.map((r) => r.trigger)).toEqual(['group', 'fit']);
  });
});
