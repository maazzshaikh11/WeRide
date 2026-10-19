/**
 * Vad DSP tests — Person D, V2.1.
 * Verifies the real high-pass filter + noise gate with synthetic signals.
 * No mocks: pure DSP math on Float32Arrays.
 */
import { Vad } from '../src/vox/vad';

const sine = (freqHz: number, amp: number, n = 320, sr = 16000, phase0 = 0) =>
  Float32Array.from({ length: n }, (_, i) => amp * Math.sin((2 * Math.PI * freqHz * (i + phase0)) / sr));

const rms = (s: Float32Array): number => {
  let sum = 0;
  for (const x of s) sum += x * x;
  return Math.sqrt(sum / s.length);
};

describe('Vad high-pass filter', () => {
  test('DC offset is blocked', () => {
    const vad = new Vad({ highPassHz: 85 });
    vad.applyHighPass(Float32Array.from(Array(800).fill(0.5))); // settle the filter
    const dc = Float32Array.from(Array(800).fill(0.5));
    vad.applyHighPass(dc);
    expect(rms(dc)).toBeLessThan(0.001);
  });

  test('1kHz tone passes ~unattenuated, 50Hz hum is attenuated', () => {
    const v1 = new Vad({ highPassHz: 85 });
    const tone = sine(1000, 1.0, 1600);
    v1.applyHighPass(tone);
    expect(rms(tone)).toBeGreaterThan(0.65); // ideal 0.707

    const v2 = new Vad({ highPassHz: 85 });
    const hum = sine(50, 1.0, 1600);
    v2.applyHighPass(hum);
    // one-pole @85Hz: |H(50Hz)| ≈ 0.5 — attenuated but not eliminated
    expect(rms(hum)).toBeLessThan(rms(tone) * 0.6);
    expect(rms(hum)).toBeGreaterThan(0.2);
  });

  test('filter state is continuous across frame boundaries', () => {
    const whole = new Vad({ highPassHz: 85 });
    const full = sine(1000, 0.5, 320);
    whole.applyHighPass(full);

    const split = new Vad({ highPassHz: 85 });
    const src = sine(1000, 0.5, 320);
    const part1 = src.slice(0, 160);
    const part2 = src.slice(160);
    split.applyHighPass(part1);
    split.applyHighPass(part2);

    // First samples differ (initial state), overall energy must match closely.
    expect(Math.abs(rms(part2) - rms(full.slice(160)))).toBeLessThan(0.02);
  });

  test('cutoff frequency is configurable', () => {
    const low = new Vad({ highPassHz: 20 });
    const high = new Vad({ highPassHz: 400 });
    const hum = sine(50, 1.0, 1600);
    const hum2 = sine(50, 1.0, 1600);
    low.applyHighPass(hum);
    high.applyHighPass(hum2);
    // 400Hz cutoff attenuates 50Hz far more than 20Hz cutoff does
    expect(rms(hum2)).toBeLessThan(rms(hum) * 0.5);
  });
});

describe('Vad noise gate', () => {
  test('sub-floor rumble is forced silent even below threshold', () => {
    const vad = new Vad({ threshold: 0.05, noiseFloor: 0.02, holdMs: 0 });
    const rumble = sine(1000, 0.01 * Math.SQRT2); // RMS ≈ 0.01 < floor
    for (let i = 0; i < 3; i++) vad.processFrame(rumble);
    expect(vad.isSpeaking).toBe(false);
  });

  test('between floor and threshold stays silent via threshold', () => {
    const vad = new Vad({ threshold: 0.05, noiseFloor: 0.02, holdMs: 0 });
    const mid = sine(1000, 0.03 * Math.SQRT2); // RMS ≈ 0.03: floor < rms < threshold
    expect(vad.processFrame(mid)).toBe(false);
  });

  test('noise gate resets the attack timer', () => {
    jest.useFakeTimers();
    jest.setSystemTime(0);
    try {
      const vad = new Vad({ threshold: 0.02, noiseFloor: 0.008, holdMs: 100, releaseMs: 10 });
      const loud = sine(1000, 0.5); // RMS ≈ 0.35
      const rumble = sine(1000, 0.005 * Math.SQRT2); // RMS ≈ 0.005 < floor

      vad.processFrame(loud); // t=0: attack starts
      jest.advanceTimersByTime(60); // t=60
      vad.processFrame(rumble); // gate: attack timer reset
      jest.advanceTimersByTime(60); // t=120
      vad.processFrame(loud); // attack restarts at t=120
      jest.advanceTimersByTime(60); // t=180: only 60ms since restart
      vad.processFrame(loud);
      expect(vad.isSpeaking).toBe(false); // would be true without the reset
      jest.advanceTimersByTime(50); // t=230: 110ms since restart
      vad.processFrame(loud);
      expect(vad.isSpeaking).toBe(true);
    } finally {
      jest.useRealTimers();
    }
  });

  test('empty frame is silent, not a crash', () => {
    const vad = new Vad();
    expect(vad.processFrame(new Float32Array(0))).toBe(false);
  });
});

describe('Vad reset', () => {
  test('reset() clears speaking state and filter state', () => {
    const vad = new Vad({ threshold: 0.01, holdMs: 0 });
    const loud = sine(1000, 0.5);
    vad.processFrame(loud);
    expect(vad.isSpeaking).toBe(true);
    vad.reset();
    expect(vad.isSpeaking).toBe(false);

    const fresh = new Vad({ threshold: 0.01, holdMs: 0 });
    const dc = Float32Array.from(Array(160).fill(0.5));
    const a = Float32Array.from(dc);
    const b = Float32Array.from(dc);
    vad.applyHighPass(a);
    fresh.applyHighPass(b);
    expect(Array.from(a)).toEqual(Array.from(b));
  });
});
