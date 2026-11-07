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
import { useRouteStore } from '@routing/client/routeStore';
import { snapToRoute } from '../utils/routeSnap';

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
    // Publish the position SNAPPED to the active route when the rider is on it, so
    // the crew sees the same dot we see. The local fix (ride recorder, hazards,
    // route origin) keeps the raw filtered position.
    const route = useRouteStore.getState().route;
    const snapped = route
      ? snapToRoute(route.path_points as unknown as Array<[number, number]>, { lat: p.lat, lng: p.lng }, p.accuracyM)
      : null;
    const wire = snapped ? { ...p, lat: snapped.lat, lng: snapped.lng } : p;
    super.publish(wire);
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
