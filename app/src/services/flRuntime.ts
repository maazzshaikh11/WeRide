/**
 * Federated-learning runtime: collects ETA features while a ride is active and
 * runs one training round when it ends.
 *
 * Nothing here runs unless the rider turned on "Improve ETAs for everyone"
 * (prefs.learn); `createFlClient` re-checks that consent before every network
 * call, so switching it off mid-ride stops uploads too. Samples stay on-device:
 * only the DP-masked delta leaves the phone.
 */
import { EtaDataCollector } from '@flvoice/fl/etaDataCollection';
import { FlDataStore } from '@flvoice/fl/flDataStore';
import { FlRoundLogger } from '@flvoice/fl/flRoundLogger';
import { useRouteStore } from '@routing/client/routeStore';
import { ROUTING_BASE_URL } from './endpoints';
import { createFlClient, flParticipationEnabled } from './flService';
import { getFlData } from './localStorage';
import { warn } from '../utils/log';

/** One sample every 2 s: enough signal for a round, cheap enough to leave running. */
const SAMPLE_INTERVAL_MS = 2000;
/** At most 256 samples are used per round (FlClient caps it too). */
const MIN_SAMPLES = 8;

let collector: EtaDataCollector | null = null;
let stopSampling: (() => void) | null = null;
let unsubscribe: (() => void) | null = null;

/** Begin sampling. No-op when already collecting or when the rider opted out. */
export function startEtaCollection(): void {
  if (collector || !flParticipationEnabled()) return;
  collector = new EtaDataCollector(new FlDataStore());

  let hasRoute = false;
  let lastRouteId: string | null = null;
  const feedRoute = (route: ReturnType<typeof useRouteStore.getState>['route']) => {
    if (!route || route.path_points.length === 0) {
      hasRoute = false;
      return;
    }
    const end = route.path_points[route.path_points.length - 1];
    if (!Array.isArray(end) || !Number.isFinite(end[0]) || !Number.isFinite(end[1])) return;
    hasRoute = true;
    lastRouteId = route.route_id;
    collector?.feedRoute({
      route_id: route.route_id,
      distance_km: route.distance_km,
      eta_minutes: route.eta_minutes,
      path_points: route.path_points,
      destination: { lat: end[0], lng: end[1] },
    });
  };

  feedRoute(useRouteStore.getState().route);
  unsubscribe = useRouteStore.subscribe((state, prev) => {
    if (state.route !== prev.route) feedRoute(state.route);
    const loc = state.lastValidLocation;
    if (loc && loc !== prev.lastValidLocation && hasRoute) {
      collector?.feedLocation({
        lat: loc.lat,
        lng: loc.lng,
        speedMps: loc.speed_mps,
        headingDeg: loc.heading_deg,
        nisScore: loc.nis_score,
        timestampHlc: loc.timestamp_hlc,
      });
    }
  });

  // The collector samples on a timer; it returns null while a route or fix is
  // missing, so starting before the first route is harmless.
  stopSampling = collector.startCollection({ collectionIntervalMs: SAMPLE_INTERVAL_MS });
  void lastRouteId;
}

/** Stop sampling and, if there is enough data, run one round in the background. */
export function stopEtaCollectionAndTrain(uid: string | null): void {
  try {
    stopSampling?.();
    unsubscribe?.();
  } catch {
    // teardown is best-effort
  }
  stopSampling = null;
  unsubscribe = null;
  collector?.stopCollection();
  collector = null;

  if (!uid || !flParticipationEnabled()) return;
  const store = new FlDataStore();
  if (store.getBatch(MIN_SAMPLES).length < MIN_SAMPLES) return;

  void (async () => {
    try {
      const client = createFlClient({ clientId: uid, serverUrl: ROUTING_BASE_URL });
      const result = await client.runRound(3);
      if (!result) return; // nothing trained (e.g. consent withdrawn mid-round)
      new FlDataStore().clear(); // do not retrain on the samples this round consumed
      new FlRoundLogger(getFlData()).logRound({
        roundId: client.trainedAgainstVersion ?? 0,
        localLoss: result.localLoss,
        participants: 1, // what this phone knows: its own submission
        timestamp: new Date().toISOString(),
      });
    } catch (e) {
      warn('[fl] round failed (will retry on a later ride):', e);
    }
  })();
}
