/**
 * Real-pipeline adapter for the simulator (STEP 0): feeds fixes through the
 * ACTUAL TrackingService — consensus gate, EKF update, stationary hold, publish —
 * instead of the first-order smoother in run.ts.
 *
 * Jest-only by design: it needs the fake clock from the caller and the RN mocks
 * in jest.setup (geolocation, sensors, MMKV). The caller advances timers, so this
 * module never touches `jest`.
 */
import { Ekf } from '@tracking/ekf';
import { TrackingService } from '@tracking/trackingService';
import { loadHlc } from '@tracking/hlcStore';

export interface PublishedFix {
  tMs: number;
  lat: number;
  lng: number;
  speedMps: number;
  headingDeg: number;
  accuracyM: number;
  nisScore: number;
  spoofFlag: boolean;
}

export interface RealPipeline {
  pushFix(lat: number, lng: number, meta: { accuracyM: number; speedMps: number; headingDeg: number; mocked?: boolean }): void;
  /** Queue the IMU sample the next tick will consume (a real phone always has one). */
  pushImu(accelForward: number, headingRate: number): void;
  /** Every fix the service published, in order. */
  published(): PublishedFix[];
  stop(): Promise<void>;
}

export async function createRealPipeline(
  opts: { imu?: boolean; holdFix?: boolean; predictPublish?: boolean; q?: number[] } = {},
): Promise<RealPipeline> {
  const ekf = new Ekf(opts.q ? { lat: 0, lng: 0, q: opts.q } : { lat: 0, lng: 0 });
  const published: PublishedFix[] = [];
  let onFix:
    | ((lat: number, lng: number, meta?: { accuracyM?: number; speedMps?: number; headingDeg?: number }) => void)
    | null = null;

  // The harness can run with or without IMU: without it the service degrades to
  // GPS-only constant-velocity prediction (a real case on gyro-less phones).
  let pendingImu: { accelForward: number; headingRate: number } | null = null;
  const sensors = {
    start: async (cb: { onGpsFix: typeof onFix }) => {
      onFix = cb.onGpsFix;
    },
    stop: async () => undefined,
    popImuSample: () => {
      const s = pendingImu;
      pendingImu = null;
      return s;
    },
  };

  const publisher = {
    publish: (p: {
      timestampHlc: string;
      lat: number;
      lng: number;
      speedMps: number;
      headingDeg: number;
      spoofFlag: boolean;
      nisScore: number;
      accuracyM: number;
    }) => {
      published.push({
        tMs: Date.now(),
        lat: p.lat,
        lng: p.lng,
        speedMps: p.speedMps,
        headingDeg: p.headingDeg,
        accuracyM: p.accuracyM,
        nisScore: p.nisScore,
        spoofFlag: p.spoofFlag,
      });
    },
    fetchLastKnown: async () => null,
    fetchGroupLastKnown: async () => [],
  };

  const service = new TrackingService({
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- structural fakes
    ekf: ekf as any,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    sensors: sensors as any,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    publisher: publisher as any,
    hlc: loadHlc(),
    holdFix: opts.holdFix,
    predictPublish: opts.predictPublish,
  });

  const started = await service.start(false);
  if (!started) throw new Error('TrackingService did not start in the harness');

  return {
    pushFix(lat, lng, meta) {
      onFix?.(lat, lng, meta);
    },
    pushImu(accelForward, headingRate) {
      pendingImu = { accelForward, headingRate };
    },
    published: () => published,
    stop: () => service.stop(),
  };
}
