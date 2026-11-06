/**
 * D2 — realistic IMU model for the simulator.
 *
 * The old harness fed `pushImu(0, 0)`: a perfect gyro and a perfect accelerometer,
 * which flatters every IMU-fusion gate. This models what a phone actually gives:
 * a yaw-rate bias, white noise, a scale error, and a tilted mount (the phone's
 * axes are not the vehicle's, so forward acceleration and world yaw are scaled by
 * cos(tilt); gravity is already removed by the platform's linear-acceleration API).
 */
export interface ImuCfg {
  /** Constant yaw-rate bias, deg/s (either sign). */
  biasDps: number;
  /** White gyro noise, deg/s RMS. */
  noiseDps: number;
  /** Fractional scale error on the yaw rate, e.g. 0.02 = 2 %. */
  scaleErr: number;
  /** Mount tilt from the vehicle's vertical, degrees. */
  tiltDeg: number;
}

export interface ImuTruth {
  /** Longitudinal acceleration, m/s². */
  accel: number;
  /** True world yaw rate, deg/s. */
  yawRateDps: number;
}

export function sampleImu(truth: ImuTruth, rand: () => number, cfg: ImuCfg): { accelForward: number; headingRate: number } {
  const gauss = () => {
    // Box-Muller; the harness' rng is uniform.
    const u = Math.max(1e-9, rand());
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand());
  };
  const scale = 1 + (rand() * 2 - 1) * cfg.scaleErr;
  const tilt = Math.cos((cfg.tiltDeg * Math.PI) / 180);
  return {
    accelForward: truth.accel * tilt + gauss() * 0.15,
    headingRate: (truth.yawRateDps * scale + cfg.biasDps + gauss() * cfg.noiseDps) * tilt,
  };
}
