/**
 * TEMPORARY ride capture for the map/navigation audit — MAP_DEBUG_LOG.
 *
 * Four CSV streams, all no-ops unless __DEV__ && MAP_DEBUG_LOG:
 *   raw       every hardware GPS fix (before the EKF)
 *   filtered  every published tick (after the EKF + stationary hold)
 *   camera    every cameraRef.setCamera call
 *   perf      once a second: JS-thread FPS + MapScreen render count
 *
 * Rows are mirrored into MMKV every second, so the crash being investigated does
 * not take the log with it. The map screen's LOG button dumps the four CSVs to
 * logcat (a single ~50 KB share wedges the Android chooser, so no Share here).
 */
import { MMKV } from 'react-native-mmkv';
import { getLocalMMKV } from './secureStorage';
import type { CameraRef, CameraStop } from '@maplibre/maplibre-react-native';
import { drainHolds, drainRawFixes, drainTicks, recentMarks, setDebugTraceEnabled } from '@tracking/debugTrace';
import { useRouteStore } from '@routing/client/routeStore';
import { buildRouteLine, projectOnRoute } from '../screens/map/live/liveRide';

/**
 * Debug capture (s4): OFF by default. Turn it on for a capture build by setting
 * this to `true` (or ENABLE_MAP_SIM builds, which the overlay still relies on for
 * its counters — the counters work without the capture loops).
 */
export const MAP_DEBUG_LOG: boolean = false;
/** Never run the loops under jest: they would keep the worker alive. */
const RUNNING = MAP_DEBUG_LOG && typeof jest === 'undefined';

const RAW_HEADER = 'tMs,rawLat,rawLng,rawAccuracyM,rawSpeedMps,rawHeadingDeg';
const FILTERED_HEADER = 'tMs,filteredLat,filteredLng,speed_mps,heading_deg,accuracy_m,nis_score,holdFrozen,routeDeviationM,alongM,stillReason,ekfUpdated,innovationM,spoof,rawLat,rawLng';
const CAMERA_HEADER = 'tMs,centerLng,centerLat,heading,pitch,zoomLevel,speed_mps,durationMs,mode,prevInFlight,trigger';
const PERF_HEADER = 'tMs,fps,mapRenders';
const HOLD_HEADER = 'tMs,kind,reason,anchorToRawM,ekfToRawM,still';
const STALL_HEADER = 'tMs,gapMs,marks';
/** Stream names, also the CSV file names the logcat dump is split back into. */
const FILE_NAMES = { raw: 'raw-gps.csv', filtered: 'filtered.csv', camera: 'camera.csv', perf: 'perf.csv', hold: 'hold.csv', stall: 'stall.csv' } as const;

type Stream = keyof typeof FILE_NAMES;
const lines: Record<Stream, string[]> = { raw: [], filtered: [], camera: [], perf: [], hold: [], stall: [] };
let cameraWrites = 0;
let cameraOverlaps = 0;
let crewPaints = 0;
let lastFps = 0;

/** Live counters for the QA metrics overlay (M1.6). */
export function mapMetrics(): { writes: number; overlaps: number; crewPaints: number; fps: number } {
  return { writes: cameraWrites, overlaps: cameraOverlaps, crewPaints, fps: lastFps };
}

/** One crew layer paint (called by the rider layer per setNativeProps). */
export function noteCrewPaint(): void {
  crewPaints += 1;
}

const headers: Record<Stream, string> = {
  raw: RAW_HEADER,
  filtered: FILTERED_HEADER,
  camera: CAMERA_HEADER,
  perf: PERF_HEADER,
  hold: HOLD_HEADER,
  stall: STALL_HEADER,
};

/** A CSV cell: numbers only, and an unknown value is empty, never "NaN". */
export function csvNum(v: number | null | undefined): string {
  return v != null && Number.isFinite(v) ? String(v) : '';
}

function append(stream: Stream, cells: Array<string | number>): void {
  if (lines[stream].length === 0) lines[stream].push(headers[stream]);
  lines[stream].push(cells.join(','));
}

let store: MMKV | null = null;
function persist(): void {
  store ??= getLocalMMKV('map_debug');
  (Object.keys(lines) as Stream[]).forEach((s) => store!.set(`csv_${s}`, lines[s].join('\n')));
}

// ---- per-second loop: drain the tracking buffers, count frames and renders ----

let frames = 0;
let renders = 0;
let lastAnimationEndsAt = 0;
let started = false;

function flush(): void {
  const tMs = Date.now();

  for (const r of drainRawFixes()) {
    append('raw', [r.tMs, csvNum(r.lat), csvNum(r.lng), csvNum(r.accuracyM), csvNum(r.speedMps), csvNum(r.headingDeg)]);
  }

  // Deviation from the active route, per fix. Ticks are drained once a second, so
  // the route read here is the one the rider was on for that fix.
  const route = useRouteStore.getState().route;
  const line = buildRouteLine(route?.path_points);
  for (const t of drainTicks()) {
    const proj = line ? projectOnRoute(line, { lat: t.lat, lng: t.lng }) : null;
    append('filtered', [
      t.tMs,
      csvNum(t.lat),
      csvNum(t.lng),
      csvNum(t.speedMps),
      csvNum(t.headingDeg),
      csvNum(t.accuracyM),
      csvNum(t.nisScore),
      t.held ? 1 : 0,
      proj ? csvNum(proj.offM) : '',
      proj ? csvNum(proj.alongM) : '',
      t.stillReason,
      t.updated ? 1 : 0,
      csvNum(t.innovM),
      t.spoof ? 1 : 0,
      csvNum(t.rawLat),
      csvNum(t.rawLng),
    ]);
  }

  for (const h of drainHolds()) {
    append('hold', [h.tMs, h.kind, h.reason, csvNum(h.anchorToRawM), csvNum(h.ekfToRawM), h.still ? 1 : 0]);
  }

  append('perf', [tMs, frames, renders]);
  lastFps = frames;
  frames = 0;
  renders = 0;

  persist();
}

let lastBeat = 0;

function ensureStarted(): void {
  if (!RUNNING || started) return;
  started = true;
  // Probe: proves whether console output survives the release build.
  console.log('MAPDBG|probe|logger started');
  // Resume a log that survived a crash: the CSV strings in MMKV are the source of
  // truth, so a killed app does not take the ride with it on the next open.
  store ??= getLocalMMKV('map_debug');
  (Object.keys(lines) as Stream[]).forEach((s) => {
    const prev = store!.getString(`csv_${s}`);
    if (prev) lines[s] = prev.split('\n');
  });
  setDebugTraceEnabled(true);
  const countFrame = (): void => {
    frames += 1;
    requestAnimationFrame(countFrame);
  };
  requestAnimationFrame(countFrame);
  setInterval(flush, 1000);

  // JS-stall watchdog: a 100 ms beat that notices its own lateness. A blocked JS
  // thread cannot report itself, so the *next* beat measures the gap.
  lastBeat = Date.now();
  setInterval(() => {
    const now = Date.now();
    const gap = now - lastBeat;
    lastBeat = now;
    if (gap > 400) append('stall', [now, gap, recentMarks(10, now)]);
  }, 100);
}

/** Call once per MapScreen render (dev only). */
export function noteMapRender(): void {
  if (!RUNNING) return;
  ensureStarted();
  renders += 1;
}

/**
 * Log the camera stop, then make the exact call MapScreen used to make.
 * `prevInFlight` is "a previous animation had not finished yet" — inferred from
 * the previous call's duration, since MapLibre RN exposes no animation state.
 * Coordinates are logged as [lng, lat] (MapLibre's order) and labelled so.
 */
export function debugSetCamera(camera: CameraRef | null, trigger: string, cfg: CameraStop): void {
  if (RUNNING) {
    ensureStarted();
    const tMs = Date.now();
    const durationMs = cfg.animationDuration ?? 0;
    const center = cfg.centerCoordinate;
    const speed = useRouteStore.getState().lastValidLocation?.speed_mps;
    append('camera', [
      tMs,
      center ? csvNum(center[0] as number) : '',
      center ? csvNum(center[1] as number) : '',
      csvNum(cfg.heading),
      csvNum(cfg.pitch),
      csvNum(cfg.zoomLevel),
      csvNum(speed),
      durationMs,
      cfg.animationMode ?? 'moveTo',
      tMs < lastAnimationEndsAt ? 1 : 0,
      trigger,
    ]);
    cameraWrites += 1;
    if (tMs < lastAnimationEndsAt) cameraOverlaps += 1;
    lastAnimationEndsAt = tMs + durationMs;
  }
  camera?.setCamera(cfg);
}

/** A camera-mode change that makes no setCamera call (gesture off, GROUP ends). */
export function logCameraEvent(trigger: 'gesture-off' | 'follow-resume' | 'group-end'): void {
  if (!RUNNING) return;
  ensureStarted();
  append('camera', [Date.now(), '', '', '', '', '', csvNum(useRouteStore.getState().lastValidLocation?.speed_mps), '', '', '', trigger]);
}

/**
 * Dump every row to logcat, untruncated and without a cap. A single ACTION_SEND
 * payload over ~50 KB wedges the Android chooser, so the CSV leaves via logcat:
 *   adb logcat -c && (tap LOG) && adb logcat -d | grep MAPDBG
 * Returns the number of rows emitted.
 */
export function exportMapDebugLogs(): number {
  if (!RUNNING) return 0;
  ensureStarted();
  flush();
  let n = 0;
  (Object.keys(lines) as Stream[]).forEach((s) => {
    const rows = lines[s];
    n += rows.length;
    // 20 rows per call: each payload must stay under logcat's ~4 KB per-entry cap,
    // or a row gets split in half.
    for (let i = 0; i < rows.length; i += 20) {
      console.log(`MAPDBG|${s}|${rows.slice(i, i + 20).join('\n')}`);
    }
    console.log(`MAPDBG|${s}|END ${rows.length}`);
  });
  return n;
}
