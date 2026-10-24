/**
 * Client for POST /route. Calls the Node.js backend.
 * Ported from routing_client.dart.
 *
 * Recalculation is debounced on the client side (batch hazard changes within 500ms
 * into one request).
 *
 * Phase 6: Supports distance-based recalculation to prevent origin-churn storms.
 */

import { RouteResponse, RouteRequest, routeResponseFromJson, routeRequestToJson } from '@app/models/routeResponse';
import { authedFetch, getIdToken, TokenSource } from '@app/services/idToken';

export interface RoutingClientParams {
  baseUrl?: string;
  onUpdate?: (route: RouteResponse) => void;
  debounceMs?: number;
  /** Minimum time between two recalculations (the request budget). */
  minRecalcIntervalMs?: number;
  /**
   * Firebase ID token source (the server requires `Authorization: Bearer <idToken>` on /route).
   * Defaults to the signed-in rider's token; override in tests.
   */
  getToken?: TokenSource;
}

function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

export class RoutingClient {
  private _baseUrl: string;
  private _onUpdate?: (route: RouteResponse) => void;
  readonly debounce: number;
  private _debounceTimer?: ReturnType<typeof setTimeout>;
  private _pendingRequest?: Partial<RouteRequest>;
  private _lastRequestOrigin?: { lat: number; lng: number };
  private _getToken: TokenSource;
  /**
   * At most one recalculation in this window (unless forced). Every request
   * costs an Ola Directions call against a 100k/month quota shared by the whole
   * crew, and a recalculation storm buys nothing: the route only really changes
   * when the rider leaves the road or the destination/hazards change.
   */
  readonly minRecalcIntervalMs: number;
  private _lastRequestAt = 0;

  constructor(params: RoutingClientParams = {}) {
    // Same default convention as the rest of the app (socketService, RouteOverlay):
    // 10.0.2.2 is the Android emulator alias for the dev machine. Pass baseUrl
    // explicitly (e.g. ROUTING_URL) for physical devices.
    this._baseUrl = params.baseUrl ?? 'http://10.0.2.2:3000';
    this._onUpdate = params.onUpdate;
    this.debounce = params.debounceMs ?? 500;
    this.minRecalcIntervalMs = params.minRecalcIntervalMs ?? 30_000;
    this._getToken = params.getToken ?? getIdToken;
  }

  /** Request a route (immediate, no debounce). */
  async requestRoute(req: Omit<RouteRequest, 'avoid_hazard_types' | 'active_hazards'> & { avoid_hazard_types?: string[]; active_hazards?: RouteRequest['active_hazards'] }): Promise<RouteResponse> {
    const fullReq: RouteRequest = {
      group_id: req.group_id,
      origin: req.origin,
      destination: req.destination,
      avoid_hazard_types: req.avoid_hazard_types ?? [],
      active_hazards: req.active_hazards,
    };
    const res = await authedFetch(
      `${this._baseUrl}/route`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(routeRequestToJson(fullReq)),
      },
      this._getToken,
    );
    if (!res.ok) throw new Error(`Route request failed: ${res.status}`);
    const route = routeResponseFromJson(await res.json() as Record<string, any>);
    this._lastRequestOrigin = req.origin;
    this._lastRequestAt = Date.now();
    this._onUpdate?.(route);
    return route;
  }

  /**
   * Debounced request — batch hazard changes within `debounce` ms into one request.
   *
   * `force` bypasses the request budget: a new destination or a new hazard must
   * be routed around now. An ordinary recalculation (the rider left the road) is
   * rate-limited, so a ride cannot burn the provider's quota.
   */
  scheduleRecalculation(
    req: Omit<RouteRequest, 'avoid_hazard_types' | 'active_hazards'> & { avoid_hazard_types?: string[]; active_hazards?: RouteRequest['active_hazards'] },
    opts: { force?: boolean } = {},
  ): void {
    if (!opts.force && this._lastRequestAt && Date.now() - this._lastRequestAt < this.minRecalcIntervalMs) {
      return; // the request budget: one recalculation per window
    }
    this._pendingRequest = req;
    if (this._debounceTimer) clearTimeout(this._debounceTimer);
    this._debounceTimer = setTimeout(() => {
      if (this._pendingRequest) this.requestRoute(this._pendingRequest as any).catch(console.error);
      this._pendingRequest = undefined;
    }, this.debounce);
  }

  /**
   * Phase 6: Distance-based recalculation.
   * Only triggers a new /route request if the rider has moved > thresholdMeters.
   * Prevents recalc storms from GPS jitter.
   */
  scheduleOriginRecalcIfMoved(
    newLocation: { lat: number; lng: number },
    destination: { lat: number; lng: number },
    groupId: string,
    avoidHazardTypes: string[],
    thresholdMeters = 100,
    activeHazards?: RouteRequest['active_hazards']
  ): void {
    if (!this._lastRequestOrigin) {
      // First location, trigger immediately
      this.scheduleRecalculation({
        group_id: groupId,
        origin: newLocation,
        destination,
        avoid_hazard_types: avoidHazardTypes,
        active_hazards: activeHazards,
      });
      return;
    }

    const distanceM = haversineMeters(
      this._lastRequestOrigin.lat,
      this._lastRequestOrigin.lng,
      newLocation.lat,
      newLocation.lng
    );

    if (distanceM > thresholdMeters) {
      this.scheduleRecalculation({
        group_id: groupId,
        origin: newLocation,
        destination,
        avoid_hazard_types: avoidHazardTypes,
        active_hazards: activeHazards,
      });
    }
  }
}