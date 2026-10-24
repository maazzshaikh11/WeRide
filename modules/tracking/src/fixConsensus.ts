/**
 * Consensus gate for raw GPS fixes.
 *
 * The EKF's own NIS test compares a measurement with the filter's own state.
 * That is fine while the filter tracks, but it deadlocks when the filter has
 * lost the track: a filter restored from a save taken 300 m back (or one that
 * stopped correcting itself) reads every real fix as a spoof, the detector
 * latches, and because a latched EKF refuses to update, the innovation never
 * shrinks and the flag can never clear. On device this froze the rider's
 * position, speed and ETA for a whole ride.
 *
 * This gate judges a fix against the rider's own recent track instead:
 *   - a fix that disagrees with the track is an outlier (spoof / bad fix) and
 *     is rejected — the filter keeps the truth and the fix is flagged;
 *   - a filter that has drifted away from the track is re-acquired at the
 *     rider's real position instead of staying frozen;
 *   - a fix whose accuracy is hopeless (a cell/wifi "fix" can be kilometres
 *     off) is not a measurement at all and is ignored.
 */

/** A fix worse than this (metres) is not a position — it is a network guess. */
export const MAX_USABLE_ACCURACY_M = 100;

/** Accuracy assumed when the platform reports none. */
export const DEFAULT_ACCURACY_M = 20;

/** How far the filter may sit from the rider's latest fix before it is re-acquired. */
export const REACQUIRE_DISTANCE_M = 50;

/** Number of recent fixes that form the track. */
const TRACK_SIZE = 5;

/** A fix further than this from the track is an outlier (never below the accuracy term). */
const OUTLIER_MIN_M = 60;

/** The outlier tolerance in units of the fix's own accuracy. */
const OUTLIER_SIGMA = 4;

/** Consecutive outliers are evidence the track itself went stale (a parked rider whose GPS snap does not come with a
 *  10 s gap): at this count the track is reset and the newest fix becomes the new truth. 4 fixes ≈ 4 s at 1 Hz, well
 *  under TRACK_STALE_MS — the position freeze and the published spoof flag are bounded by this instead. */
export const OUTLIER_RESET_COUNT = 4;

/**
 * A gap in fixes longer than this means the track is stale (tunnel, app in the
 * background): the rider has moved on and the next fix starts a new track.
 */
export const TRACK_STALE_MS = 10_000;

const METERS_PER_DEG_LAT = 111320;

export type FixVerdict =
  /** The fix agrees with the track: use it. */
  | 'accept'
  /** The fix disagrees with the track: reject it and flag it. */
  | 'outlier'
  /** The fix is not a measurement (hopeless accuracy): ignore it. */
  | 'unusable';

function distanceMeters(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const dNorth = (b.lat - a.lat) * METERS_PER_DEG_LAT;
  const dEast = (b.lng - a.lng) * METERS_PER_DEG_LAT * Math.cos((a.lat * Math.PI) / 180);
  return Math.hypot(dNorth, dEast);
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

export class FixConsensus {
  private _track: { lat: number; lng: number; accuracyM: number; atMs: number }[] = [];

  // A persistent adversarial spoofer wins under any trust-regeneration (it also
  // wins via the 10 s tunnel gap): the crew's eyes are the backstop. This only
  // bounds the freeze.
  private _streak = 0;

  /**
   * The rider's current track position (the median of the recent fixes).
   * Null until the first accepted fix.
   */
  get consensus(): { lat: number; lng: number } | null {
    if (this._track.length === 0) return null;
    return {
      lat: median(this._track.map((f) => f.lat)),
      lng: median(this._track.map((f) => f.lng)),
    };
  }

  /** The most recent accepted fix — where the rider is right now. */
  get latest(): { lat: number; lng: number } | null {
    const last = this._track[this._track.length - 1];
    return last ? { lat: last.lat, lng: last.lng } : null;
  }

  /**
   * How far a fix may sit from the track before it counts as an outlier.
   * Besides the fix's own accuracy this allows for the rider's own movement
   * between two fixes, so a fast rider is never mistaken for a spoof.
   */
  private _tolerance(accuracyM: number): number {
    let tolerance = Math.max(OUTLIER_MIN_M, OUTLIER_SIGMA * accuracyM);
    const last = this._track[this._track.length - 1];
    const prev = this._track[this._track.length - 2];
    if (last) {
      const elapsedS = Math.max((Date.now() - last.atMs) / 1000, 0);
      // The track's own speed (from the last two fixes) bounds how far the
      // rider can have moved since the previous fix.
      const speedMps = prev ? distanceMeters(prev, last) / Math.max((last.atMs - prev.atMs) / 1000, 0.001) : 0;
      tolerance = Math.max(tolerance, speedMps * elapsedS * 2 + OUTLIER_MIN_M * 0.5);
    }
    return tolerance;
  }

  /**
   * Classify a raw fix and record it when it is accepted.
   * Rejected fixes never enter the track, so one bad fix cannot poison it.
   */
  push(lat: number, lng: number, accuracyM?: number): FixVerdict {
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return 'unusable';

    const accuracy =
      accuracyM != null && Number.isFinite(accuracyM) && accuracyM > 0
        ? accuracyM
        : DEFAULT_ACCURACY_M;

    // A network "fix" is not a measurement: it is not evidence of anything and
    // it must never move the filter.
    if (accuracy > MAX_USABLE_ACCURACY_M) return 'unusable';

    // A long gap in fixes (a tunnel, an underpass, the app in the background)
    // means the old track is stale: the rider really has moved on, so the new
    // fix starts a new track instead of being judged against the old one.
    const last = this._track[this._track.length - 1];
    if (last && Date.now() - last.atMs > TRACK_STALE_MS) {
      this._track = [];
    }

    // Outlier test against the track. Needs a couple of fixes to judge.
    const latest = this.latest;
    if (this._track.length >= 2 && latest) {
      const tolerance = this._tolerance(accuracy);
      if (distanceMeters(latest, { lat, lng }) > tolerance) {
        this._streak += 1;
        if (this._streak >= OUTLIER_RESET_COUNT) {
          this._track = [{ lat, lng, accuracyM: accuracy, atMs: Date.now() }];
          this._streak = 0;
          return 'accept';
        }
        return 'outlier';
      }
    }
    this._streak = 0;

    this._track.push({ lat, lng, accuracyM: accuracy, atMs: Date.now() });
    if (this._track.length > TRACK_SIZE) this._track.shift();
    return 'accept';
  }

  /**
   * True when the filter has lost the rider: it sits further than
   * `thresholdM` from the rider's latest fix. A filter that still tracks
   * stays within a few metres, so this only trips on a genuinely lost filter.
   */
  isFilterDrifted(filterLat: number, filterLng: number, thresholdM = REACQUIRE_DISTANCE_M): boolean {
    const latest = this.latest;
    if (!latest) return false;
    if (!Number.isFinite(filterLat) || !Number.isFinite(filterLng)) return false;
    return distanceMeters(latest, { lat: filterLat, lng: filterLng }) > thresholdM;
  }

  reset(): void {
    this._track = [];
    this._streak = 0;
  }
}
