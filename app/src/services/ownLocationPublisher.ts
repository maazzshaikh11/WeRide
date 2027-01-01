/**
 * OwnLocationPublisher — hands the rider's own EKF-verified fix back to the app.
 *
 * Why this exists: the server fans `location:update` out with `socket.to(room)`,
 * which deliberately excludes the sender. A rider therefore never receives their
 * own fix over the socket, so anything that needs "where am I" (route origin,
 * hazard reports, stop distances) must be fed from the publish path itself.
 *
 * Subclasses Person A's LocationPublisher without modifying it: publishing
 * behaviour (socket + throttled Firestore write) is untouched.
 */
import {
  LocationPublisher,
  LocationPublisherParams,
  VerifiedLocationPayload,
} from '@tracking/locationPublisher';
import { VerifiedLocation } from '../models/verifiedLocation';

// The "may I publish this fix?" rule lives in utils/ownFix (no Firebase in
// that import graph) and is re-exported here for the existing call sites.
export { ACCEPTABLE_ACCURACY_M, isUsableOwnFix } from '../utils/ownFix';

export class OwnLocationPublisher extends LocationPublisher {
  private _onOwnFix: (fix: VerifiedLocation) => void;

  constructor(params: LocationPublisherParams, onOwnFix: (fix: VerifiedLocation) => void) {
    super(params);
    this._onOwnFix = onOwnFix;
  }

  publish(p: VerifiedLocationPayload): void {
    if (!Number.isFinite(p.lat) || !Number.isFinite(p.lng)) return;
    // Share the same filtered position used locally. Route matching is a
    // presentation decision; applying it before transmission can move a rider
    // to a different road and distort distances and emergency context.
    super.publish(p);
    this._onOwnFix({
      rider_id: this.riderId,
      group_id: this.groupId,
      timestamp_hlc: p.timestampHlc,
      lat: p.lat,
      lng: p.lng,
      speed_mps: p.speedMps,
      heading_deg: p.headingDeg,
      spoof_flag: p.spoofFlag,
      nis_score: p.nisScore,
      accuracy_m: p.accuracyM,
    });
  }
}
