/**
 * Motion track (M2.2, spec D1): a predictive linear chase used by the own marker,
 * the camera and every crew avatar, so relative positions stay consistent.
 *
 * On each sample the target is `position + velocity × expected interval` (capped);
 * the displayed point then moves at constant velocity from *where it currently is*
 * to that target over the interval. No jumps, no per-frame camera work.
 */
import { T } from '../mapTuning';

export interface Sample {
  lat: number;
  lng: number;
  speed: number;
  heading: number;
}

export interface LatLng {
  lat: number;
  lng: number;
}

const M_PER_DEG_LAT = 111_320;

export interface MotionOptions {
  /** Expected time to the next sample (ms). Defaults to the measured gap. */
  intervalMs?: number;
  /** Cap for the prediction, metres (crew uses CREW_PRED_MAX_M). */
  predMaxM?: number;
  /** Fraction of the interval to extrapolate (default PRED_FACTOR). */
  factor?: number;
}

export class MotionTrack {
  private lat = 0;
  private lng = 0;
  private fromLat = 0;
  private fromLng = 0;
  private toLat = 0;
  private toLng = 0;
  private startedAt = 0;
  private durationMs = 0;
  /** -1 = no sample yet (0 is a valid clock value under fake timers). */
  private lastSampleAt = -1;
  private lastSpeed = 0;
  private primed = false;

  /** True once a sample has been shown (the caller can skip the fade-in). */
  get hasPosition(): boolean {
    return this.primed;
  }

  sample(s: Sample, now: number, opts: MotionOptions = {}): void {
    const gap = this.lastSampleAt >= 0 ? now - this.lastSampleAt : 0;
    this.lastSampleAt = now;

    const interval = Math.min(
      T.CREW_DT_MAX_MS,
      Math.max(T.CREW_DT_MIN_MS, opts.intervalMs ?? (gap || T.CREW_DT_MIN_MS)),
    );
    const predMax = opts.predMaxM ?? T.CREW_PRED_MAX_M;
    const dtS = interval / 1000;
    // G6: extrapolate with the AVERAGE speed of the last interval, not the current
    // one. At constant speed the two are equal; while braking the current speed
    // alone overshoots (measured 3.9 m at 3 m/s²). A strong deceleration predicts
    // nothing at all — the rider is about to stop, not to keep the old speed.
    const decel = (s.speed - this.lastSpeed) / dtS;
    const vPred = decel < T.PRED_DECEL_CUTOFF ? 0 : (s.speed + this.lastSpeed) / 2;
    const distM = Math.min(vPred * dtS * (opts.factor ?? T.PRED_FACTOR), predMax);
    const rad = (s.heading * Math.PI) / 180;
    const target = {
      lat: s.lat + (distM * Math.cos(rad)) / M_PER_DEG_LAT,
      lng: s.lng + (distM * Math.sin(rad)) / (M_PER_DEG_LAT * Math.cos((s.lat * Math.PI) / 180)),
    };

    const current = this.primed ? this.at(now) : { lat: s.lat, lng: s.lng };
    const jumpM = this.primed ? meters(current, s) : 0;

    if (!this.primed || jumpM > T.CREW_RECONNECT_SNAP_M) {
      // First sample, or a reconnect: show the truth immediately (no slide-in).
      this.primed = true;
      this.lat = s.lat;
      this.lng = s.lng;
      this.fromLat = s.lat;
      this.fromLng = s.lng;
      this.toLat = s.lat;
      this.toLng = s.lng;
      this.startedAt = now;
      this.durationMs = 0;
      this.lastSampleAt = now;
      this.lastSpeed = s.speed; // the next interval's average starts from here
      return;
    }

    this.fromLat = current.lat;
    this.fromLng = current.lng;
    this.toLat = target.lat;
    this.toLng = target.lng;
    this.startedAt = now;
    // A big jump eases quickly instead of gliding for a second; a target that is
    // where we already are needs no chase at all (a parked bike must not "move").
    const needsChase = meters(current, target) > 0.01;
    this.durationMs = !needsChase ? 0 : jumpM > T.CREW_SNAP_M ? 300 : interval;
    this.lastSpeed = s.speed;
    this.lat = current.lat;
    this.lng = current.lng;
  }

  /** The position to draw at `now` (linear between the last from/to). */
  at(now: number): LatLng {
    if (!this.primed) return { lat: 0, lng: 0 };
    if (this.durationMs <= 0) return { lat: this.toLat, lng: this.toLng };
    const k = Math.max(0, Math.min(1, (now - this.startedAt) / this.durationMs));
    return {
      lat: this.fromLat + (this.toLat - this.fromLat) * k,
      lng: this.fromLng + (this.toLng - this.fromLng) * k,
    };
  }

  /** The point the chase is heading for (the predictive target). */
  get targetPoint(): LatLng {
    return { lat: this.toLat, lng: this.toLng };
  }

  /** True while the chase still has ground to cover. */
  moving(now: number): boolean {
    return this.primed && this.durationMs > 0 && now < this.startedAt + this.durationMs;
  }

  /** Jump straight to a point (reconnect / app resume). */
  snap(p: LatLng, now: number): void {
    this.primed = true;
    this.lat = p.lat;
    this.lng = p.lng;
    this.fromLat = p.lat;
    this.fromLng = p.lng;
    this.toLat = p.lat;
    this.toLng = p.lng;
    this.startedAt = now;
    this.durationMs = 0;
    this.lastSampleAt = now;
    this.lastSpeed = 0;
  }
}

function meters(a: LatLng, b: LatLng): number {
  const dNorth = (b.lat - a.lat) * M_PER_DEG_LAT;
  const dEast = (b.lng - a.lng) * M_PER_DEG_LAT * Math.cos((a.lat * Math.PI) / 180);
  return Math.hypot(dNorth, dEast);
}
