/**
 * The only camera writer (spec 4.4). Modes, single-flight scheduling, the
 * follow dead-band and the padding policy live here — nothing else calls
 * setCamera once the migration is complete.
 *
 * Crash constraint (0814b8b): a write that lands while an animation may still be
 * running is DEFERRED, never issued. `busyUntil` is `now + duration + 50`.
 */
import { T } from '../mapTuning';

export type CameraMode = 'INTRO' | 'FOLLOW' | 'FREE' | 'OVERVIEW' | 'GROUP_FIT' | 'SOS_FOCUS' | `RIDER_FOCUS:${string}`;

export interface CameraPadding {
  paddingTop?: number;
  paddingRight?: number;
  paddingBottom?: number;
  paddingLeft?: number;
}

export interface CameraStopLike {
  centerCoordinate?: number[];
  zoomLevel?: number;
  pitch?: number;
  heading?: number;
  padding?: CameraPadding;
  animationDuration?: number;
  animationMode?: 'easeTo' | 'linearTo' | 'moveTo' | 'flyTo';
}

export interface FollowFix {
  lat: number;
  lng: number;
  heading: number;
}

/**
 * A7: speed-adaptive follow zoom. Interpolates ZOOM_TABLE at the rider's speed,
 * adds the maneuver boost when a stop is close, and slews at most
 * ZOOM_SLEW_PER_S x dt from the previous zoom so the camera never jumps.
 */
export function speedZoom(speedMps: number, stopDistanceM: number | null, prevZoom: number, dtS: number): number {
  const table = T.ZOOM_TABLE;
  let z = table[table.length - 1][1];
  for (let i = 1; i < table.length; i += 1) {
    if (speedMps <= table[i][0]) {
      const [s0, z0] = table[i - 1];
      const [s1, z1] = table[i];
      z = z0 + ((speedMps - s0) / (s1 - s0)) * (z1 - z0);
      break;
    }
  }
  if (stopDistanceM != null && stopDistanceM <= T.MANEUVER_ZOOM_DIST_M) z += T.MANEUVER_ZOOM_BOOST;
  const slew = T.ZOOM_SLEW_PER_S * Math.min(5, Math.max(0.001, dtS));
  return Math.max(prevZoom - slew, Math.min(prevZoom + slew, z));
}

export interface ControllerDeps {
  /** The actual MapLibre write (MapScreen passes debugSetCamera so logging works). */
  write: (stop: CameraStopLike, trigger: string) => void;
  /** Monotonic clock; defaults to the wall clock (Date.now is monotonic enough here). */
  now?: () => number;
  /** Viewport height in points (or a getter, so rotation needs no rebuild). */
  height?: number | (() => number);
  /** Zoom used by FOLLOW until M5's speed table lands. */
  followZoom?: number;
  /** Called when a write had to wait for the animation in flight (diagnostics). */
  onDeferred?: (trigger: string) => void;
}

export interface MoveOptions {
  mode: CameraMode;
  trigger: string;
  /** User-initiated moves outrank FOLLOW when both are waiting. */
  priority?: number;
}

const M_PER_DEG_LAT = 111_320;
const ANIMATION_SLACK_MS = 50;
const FOLLOW_PRIORITY = 1;
const USER_PRIORITY = 2;

export class CameraController {
  private _mode: CameraMode = 'FREE';
  private lastCam: { lat: number; lng: number; h: number } | null = null;
  private busyUntil = 0;
  private lastFollowWriteAt = 0;
  private pending: { stop: CameraStopLike; trigger: string; priority: number } | null = null;
  private flushTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(private deps: ControllerDeps) {}

  get mode(): CameraMode {
    return this._mode;
  }

  get busy(): boolean {
    return (this.deps.now?.() ?? Date.now()) < this.busyUntil;
  }

  /** Forget the dead-band reference (FOLLOW -> FOLLOW after a gesture). */
  reset(): void {
    this.lastCam = null;
  }

  /** Every mode change clears the dead-band so the next FOLLOW tick writes. */
  setMode(mode: CameraMode): void {
    if (mode === this._mode) return;
    this._mode = mode;
    this.lastCam = null;
  }

  /** A non-follow move (intro, GROUP, SOS, fit, no-route). Always padded to zero. */
  move(stop: CameraStopLike, opts: MoveOptions): void {
    this.setMode(opts.mode);
    this.commit({ ...stop, padding: padZero(stop.padding) }, opts.trigger, opts.priority ?? USER_PRIORITY);
  }

  /**
   * One FOLLOW tick. Returns true when a write was issued.
   * Re-entry (after any mode change or a gesture) eases; steady follow is
   * linearTo with the real gap between fixes.
   */
  follow(fix: FollowFix, mini = false): boolean {
    if (this._mode !== 'FOLLOW') this.setMode('FOLLOW');
    const now = this.deps.now?.() ?? Date.now();
    if (now < this.busyUntil) return false; // single-flight: never re-stop an animation

    const prev = this.lastCam;
    const h = fix.heading;
    const movedM = prev
      ? Math.hypot((fix.lat - prev.lat) * M_PER_DEG_LAT, (fix.lng - prev.lng) * M_PER_DEG_LAT * 0.94)
      : Infinity;
    const turnedDeg = prev ? Math.abs(((h - prev.h + 540) % 360) - 180) : Infinity;
    if (prev && movedM < T.DEADBAND_M && turnedDeg < T.DEADBAND_DEG) return false;

    const reentry = !prev;
    // busyUntil = now + duration + SLACK, so the animation must END one slack
    // before the next fix or every other tick would be skipped (2 s camera steps).
    const gap = Math.min(T.FOLLOW_DT_MAX_MS, Math.max(T.FOLLOW_DT_MIN_MS, now - this.lastFollowWriteAt));
    const duration = reentry ? T.REENTRY_MS : Math.max(T.FOLLOW_DT_MIN_MS, gap - ANIMATION_SLACK_MS);

    this.writeNow(
      {
        centerCoordinate: [fix.lng, fix.lat],
        zoomLevel: mini ? 16 : (this.deps.followZoom ?? T.FOLLOW_ZOOM_FALLBACK),
        pitch: mini ? 0 : T.FOLLOW_PITCH,
        heading: h,
        padding: mini ? padZero() : followPadding(this.viewportHeight()),
        animationDuration: duration,
        animationMode: reentry ? 'easeTo' : 'linearTo',
      },
      reentry ? 'follow-resume' : 'follow',
    );
    this.lastCam = { lat: fix.lat, lng: fix.lng, h };
    this.lastFollowWriteAt = now;
    this.busyUntil = now + duration + ANIMATION_SLACK_MS;
    return true;
  }

  /** Drop a queued move (e.g. leaving the screen). */
  dispose(): void {
    if (this.flushTimer) clearTimeout(this.flushTimer);
    this.flushTimer = null;
    this.pending = null;
  }

  private viewportHeight(): number {
    const h = this.deps.height;
    return typeof h === 'function' ? h() : (h ?? 0);
  }

  private commit(stop: CameraStopLike, trigger: string, priority: number): void {
    const now = this.deps.now?.() ?? Date.now();
    if (now < this.busyUntil) {
      // Latest wins, but a user move never loses to a follow tick.
      if (!this.pending || priority >= this.pending.priority) this.pending = { stop, trigger, priority };
      this.deps.onDeferred?.(trigger);
      this.scheduleFlush(this.busyUntil - now);
      return;
    }
    this.writeNow(stop, trigger);
    const duration = stop.animationDuration ?? 0;
    this.busyUntil = now + duration + ANIMATION_SLACK_MS;
  }

  private scheduleFlush(inMs: number): void {
    if (this.flushTimer) clearTimeout(this.flushTimer);
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      const p = this.pending;
      this.pending = null;
      if (p) this.commit(p.stop, p.trigger, p.priority);
    }, Math.max(0, inMs));
  }

  private writeNow(stop: CameraStopLike, trigger: string): void {
    this.deps.write(stop, trigger);
  }
}

/**
 * FOLLOW puts the rider at FOLLOW_CENTER_Y_RATIO of the viewport, clear of the
 * bottom HUD. Padding shrinks the usable viewport, so the offset is BOTTOM
 * padding: centre = (top + (height - bottom)) / 2 = ratio * height
 *   => bottom = height * (1 - 2 * ratio)  (0 when ratio >= 0.5).
 * Every other mode is unpadded.
 */
export function followPadding(height: number): CameraPadding {
  const bottom = Math.max(0, Math.round(height * (1 - 2 * T.FOLLOW_CENTER_Y_RATIO)));
  return { paddingTop: 0, paddingRight: 0, paddingBottom: bottom, paddingLeft: 0 };
}

function padZero(p?: CameraPadding): CameraPadding {
  return { paddingTop: 0, paddingRight: 0, paddingBottom: 0, paddingLeft: 0, ...(p ?? {}) };
}
