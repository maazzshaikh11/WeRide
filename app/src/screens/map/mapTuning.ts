/**
 * Every map tunable (spec R4). Defaults from MAP_MASTER_SPEC section 8 — the
 * owner adjusts numbers here, never in the logic.
 */
export const T = {
  // camera
  FOLLOW_PITCH: 55,
  /** Until M1's speed table lands, the follow zoom is this fixed value. */
  FOLLOW_ZOOM_FALLBACK: 17,
  /** Where the rider sits vertically (0 = top, 1 = bottom). 0.45 = just above
   *  the middle, clear of the speed/ETA cluster and the control keys. */
  FOLLOW_CENTER_Y_RATIO: 0.45,
  FOLLOW_DT_MIN_MS: 400,
  FOLLOW_DT_MAX_MS: 1200,
  REENTRY_MS: 700,
  REENTRY_SETTLE_MS: 850,
  DEADBAND_M: 0.8,
  DEADBAND_DEG: 2,
  AUTO_RETURN_MS: 8000,
  GROUP_VIEW_MS: 7000,
  /** m/s -> zoom, linearly interpolated. */
  ZOOM_TABLE: [[0, 18], [2, 17.5], [8, 17], [16, 16.5], [25, 16]] as ReadonlyArray<[number, number]>,
  ZOOM_SLEW_PER_S: 0.15,
  MANEUVER_ZOOM_BOOST: 0.6,
  MANEUVER_ZOOM_DIST_M: 120,

  // heading
  HEADING_HOLD_IN_MPS: 1.5,
  HEADING_HOLD_OUT_MPS: 2.5,
  HEADING_TAU_CAM_S: 0.6,
  HEADING_TAU_ARROW_S: 0.25,
  HEADING_MAX_RATE_DPS: 120,
  HEADING_DEADBAND_DEG: 1.5,
  ROUTE_BEARING_LOOKAHEAD_M: 20,

  // snap and off-route
  /** C4a: association radius = clamp(2.5 x accuracy, 10, 35) m. */
  SNAP_MAX_DIST_M: 35,
  SNAP_MIN_DIST_M: 10,
  SNAP_ACCURACY_MULT: 2.5,
  SNAP_DEFAULT_ACCURACY_M: 5,
  /** C4b: reject a route association whose bearing differs by more than this. */
  SNAP_HEADING_MAX_DEG: 35,
  SNAP_HEADING_MIN_SPEED_MPS: 3,
  /** C4c: dead-reckon along the route this long before releasing a deviation. */
  SNAP_HOLD_MS: 8000,
  SNAP_BACK_WINDOW_M: 20,
  SNAP_FWD_MIN_M: 100,
  SNAP_FWD_SPEED_S: 4,
  SNAP_REENTER_COUNT: 3,
  SNAP_REENTER_DIST_M: 20,
  OFFROUTE_HOLD_MS: 5000,

  // prediction (own)
  PRED_MIN_SPEED_MPS: 2,
  PRED_FACTOR: 0.8,
  PRED_MAX_M: 15,
  PRED_DECEL_CUTOFF: -2,

  // crew
  CREW_RENDER_HZ: 30,
  CREW_DT_MIN_MS: 700,
  CREW_DT_MAX_MS: 1500,
  CREW_PRED_MAX_M: 25,
  CREW_COAST_MS: 1000,
  CREW_STALE_MS: 10000,
  CREW_DIM_MS: 30000,
  CREW_SNAP_M: 40,
  CREW_RECONNECT_SNAP_M: 150,
  CREW_BEARING_HOLD_MPS: 1.5,
  CREW_LABEL_MIN_ZOOM: 15,

  // reliability
  DEADRECKON_MAX_MS: 6000,
  GPS_WEAK_AFTER_MS: 3000,
} as const;

export type Tuning = typeof T;
