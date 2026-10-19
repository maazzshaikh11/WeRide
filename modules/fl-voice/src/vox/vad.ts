/**
 * Voice Activity Detection — Person D, V2.1.
 * Energy-based VAD with real DSP preprocessing, dependency-free:
 *   1. One-pole high-pass filter (stateful across frames) — cuts wind rumble
 *      and DC offset. y[n] = a*(y[n-1] + x[n] - x[n-1]), a = RC/(RC+dt).
 *   2. Noise gate — frames below `noiseFloor` RMS are forced silent and reset
 *      the attack timer (rejects engine/road rumble that sits under speech).
 *   3. Threshold + hold (attack) / release timers — hysteresis so speech
 *      doesn't chatter at the boundary.
 * Ported from vad.dart.
 *
 * Frame source: feed PCM Float32Array frames via processFrame(). Where the
 * frames come from is platform-specific — see vox/audioFrameSource.ts for the
 * integration boundary.
 */

export interface VadParams {
  /** Sample rate of incoming frames (Hz). Default 16000. */
  sampleRate?: number;
  /** RMS energy threshold for speech. Default 0.02. */
  threshold?: number;
  /** Min time above threshold to trigger. Default 100ms. */
  holdMs?: number;
  /** Min time below threshold to release. Default 300ms. */
  releaseMs?: number;
  /** High-pass cutoff (Hz). Default 85 — cuts wind/engine rumble. */
  highPassHz?: number;
  /** Noise-gate floor: RMS below this is forced silent. Default 0.008. */
  noiseFloor?: number;
}

export class Vad {
  readonly sampleRate: number;
  readonly threshold: number;
  readonly holdMs: number;
  readonly releaseMs: number;
  readonly highPassHz: number;
  readonly noiseFloor: number;

  private _speaking = false;
  private _aboveSince?: number;
  private _belowSince?: number;
  // One-pole high-pass state (persists across frames for continuity).
  private _hpXPrev = 0;
  private _hpYPrev = 0;
  private readonly _hpAlpha: number;

  constructor(params: VadParams = {}) {
    this.sampleRate = params.sampleRate ?? 16000;
    this.threshold = params.threshold ?? 0.02;
    this.holdMs = params.holdMs ?? 100;
    this.releaseMs = params.releaseMs ?? 300;
    this.highPassHz = params.highPassHz ?? 85.0;
    this.noiseFloor = params.noiseFloor ?? 0.008;
    const dt = 1 / this.sampleRate;
    const rc = 1 / (2 * Math.PI * this.highPassHz);
    this._hpAlpha = rc / (rc + dt);
  }

  get isSpeaking(): boolean {
    return this._speaking;
  }

  /** Clear filter state and speaking state (e.g. on session stop). */
  reset(): void {
    this._speaking = false;
    this._aboveSince = undefined;
    this._belowSince = undefined;
    this._hpXPrev = 0;
    this._hpYPrev = 0;
  }

  /**
   * Apply the high-pass filter to a frame IN PLACE and return it.
   * Exposed for tests; processFrame() applies it internally.
   */
  applyHighPass(samples: Float32Array): Float32Array {
    const a = this._hpAlpha;
    let xPrev = this._hpXPrev;
    let yPrev = this._hpYPrev;
    for (let n = 0; n < samples.length; n++) {
      const x = samples[n];
      const y = a * (yPrev + x - xPrev);
      samples[n] = y;
      xPrev = x;
      yPrev = y;
    }
    this._hpXPrev = xPrev;
    this._hpYPrev = yPrev;
    return samples;
  }

  /** Feed an audio frame (Float32Array PCM samples). Returns speaking state. */
  processFrame(samples: Float32Array): boolean {
    // Work on a copy — callers may reuse their buffer.
    const filtered = this.applyHighPass(Float32Array.from(samples));
    const rms = this._rms(filtered);
    const now = Date.now();

    // Noise gate: sub-floor energy is forced silent and resets the attack timer.
    if (rms < this.noiseFloor) {
      this._aboveSince = undefined;
      this._belowSince ??= now;
      if (this._speaking && now - this._belowSince >= this.releaseMs) {
        this._speaking = false;
      }
      return this._speaking;
    }

    if (rms > this.threshold) {
      this._belowSince = undefined;
      this._aboveSince ??= now;
      if (!this._speaking && now - this._aboveSince >= this.holdMs) {
        this._speaking = true;
      }
    } else {
      this._aboveSince = undefined;
      this._belowSince ??= now;
      if (this._speaking && now - this._belowSince >= this.releaseMs) {
        this._speaking = false;
      }
    }
    return this._speaking;
  }

  private _rms(samples: Float32Array): number {
    if (samples.length === 0) return 0;
    let sum = 0;
    for (const s of samples) sum += s * s;
    return Math.sqrt(sum / samples.length);
  }
}
