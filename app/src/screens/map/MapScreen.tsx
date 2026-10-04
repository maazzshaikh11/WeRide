/**
 * Live map screen — Ember rebuild of MapScreen (prototype v-live).
 * All Person A/B/C wiring is preserved exactly (TrackingService lifecycle,
 * riders subscribe + seed, ride-plan load, hazard/SOS/route overlays,
 * quick signals (inline chips, same real 'signal:send' event), SOS resolve):
 *  - Header: back + live pill (real group name) + alerts bell + new-hazard dot
 *  - Crash-detection banner while tracking is armed
 *  - Destination banner in nav mode (real destination + km remaining —
 *    no maneuver backend exists, so no turn instructions are faked)
 *  - Hazard card for the nearest ACTIVE cluster (real distance):
 *    Dismiss hides it; Reroute adds its type to avoidHazardTypes so the
 *    real routing pipeline recalculates around it
 *  - Zoom / recenter via the real Mapbox camera
 *  - PTT opens the real voice intercom sheet; SOS hold (0.9s) opens the
 *    10s countdown, then triggerSos fires for real and SosActive opens
 *  - Live panel: my speed (real VerifiedLocation.speed_mps), distance to
 *    go (real route), ETA clock (real eta_minutes), rider strip with real
 *    speed + haversine km-to-destination per rider
 */
import React, { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { View, StyleSheet, Text, Linking, Pressable, ScrollView } from 'react-native';
import MapboxGL from '@rnmapbox/maps';

import { MAPBOX_TOKEN } from '@env';
import RiderMarkerOverlay, { RiderInfoCard } from './overlays/RiderMarkerOverlay';
import { HazardOverlayMapLayer, HazardOverlayInfoCard } from './overlays/HazardOverlay';
import { SosOverlayMapLayer, SosOverlayInfoCards, ActiveSos } from './overlays/SosOverlay';
import RouteOverlay from './overlays/RouteOverlay';
import FlStatusOverlay from './overlays/FlStatusOverlay';
import { useAppStore } from '../../store/appStore';
import { useRidersStore } from '../../store/ridersStore';
import { useRouteStore } from '@routing/client/routeStore';
import { useToastStore } from '../../store/toastStore';
import { useAlertDotStore } from '../../store/alertDotStore';
import { useSettingsStore } from '../../store/settingsStore';
import { useEmergencyContactsStore } from '../../store/emergencyContactsStore';
import { useRidePlanStore } from '../../store/ridePlanStore';
import { useStopsStore } from '../../store/stopsStore';
import { haversineMeters } from '../../utils/geoUtils';
import { isLiveHazard } from '../../utils/hazardFreshness';
import { useUnits, formatKm, formatSpeedKmh } from '../../utils/units';
import { triggerSos, resolveSos } from '@hazard/services/sosService';
import { resolveHazard } from '@hazard/services/hazardService';
import { GroupService } from '@routing/group/groupService';
import { EmberColors, EmberFonts, EmberRadius } from '../../theme/ember';
import EmberBadge from '../../components/ember/EmberBadge';
import EmberButton from '../../components/ember/EmberButton';
import EmberToastStack from '../../components/ember/EmberToastStack';
import HoldToConfirm from '../../components/ember/HoldToConfirm';
import SosCountdownModal from '../../components/ember/SosCountdownModal';
import { EmberAvatar } from '../../components/ember/EmberAvatar';
import HazardSheet from '../ember/sheets/HazardSheet';
import StopsSheet from '../ember/sheets/StopsSheet';
import VoiceSheet from '../ember/sheets/VoiceSheet';
import EndRideSheet from '../ember/sheets/EndRideSheet';

// Phase 6 — tracking service wiring (Person A, unchanged)
import { Ekf } from '@tracking/ekf';
import { SensorStream } from '@tracking/sensorStream';
import { LocationPublisher } from '@tracking/locationPublisher';
import { TrackingService } from '@tracking/trackingService';
import { loadHlc } from '@tracking/hlcStore';
import { getLocationSocket } from '../../services/socketService';

// Quick-signal chips (prototype sigrow) — same labels + same real
// 'signal:send' socket event as SignalMenu; inline per the demo.
const QUICK_SIGNALS = [
  { emoji: '✋', label: 'Wait for me' },
  { emoji: '🅿️', label: 'Pull over' },
  { emoji: '⛽', label: 'Need fuel' },
  { emoji: '👍', label: 'All good' },
];

MapboxGL.setAccessToken(MAPBOX_TOKEN ?? '');

export default function MapScreen({ navigation, route: navRoute }: any) {
  // No demo fallback: without a real group there is nothing to track.
  const paramGroup: string | undefined = navRoute?.params?.groupId;
  const storeGroupId = useAppStore((s) => s.groupId);
  const groupId = paramGroup ?? storeGroupId;
  const navMode: boolean = navRoute?.params?.mode === 'nav';
  const userId = useAppStore((s) => s.userId);
  const riders = useRidersStore((s) => s.riders);
  const connected = useRidersStore((s) => s.connected);
  const lastValidLocation = useRouteStore((s) => s.lastValidLocation);
  const currentLocation = useRouteStore((s) => s.currentLocation);
  const routeData = useRouteStore((s) => s.route);
  const activeClusters = useRouteStore((s) => s.activeClusters);
  const avoidHazardTypes = useRouteStore((s) => s.avoidHazardTypes);
  const setAvoidHazardTypes = useRouteStore((s) => s.setAvoidHazardTypes);
  const destination = useRidePlanStore((s) => s.destination);
  const push = useToastStore((s) => s.push);
  const hasNewAlerts = useAlertDotStore((s) => s.hasNew);
  const reportAlerts = useAlertDotStore((s) => s.report);
  const contactCount = useEmergencyContactsStore((s) => s.contacts.length);
  const units = useUnits();
  const crashDetection = useSettingsStore((s) => s.crashDetection);

  // UI state
  const [countdownOpen, setCountdownOpen] = useState(false);
  const [hazardOpen, setHazardOpen] = useState(false);
  const [stopsOpen, setStopsOpen] = useState(false);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [endOpen, setEndOpen] = useState(false);
  const [sosEvents, setSosEvents] = useState<ActiveSos[]>([]);
  const [selectedHazard, setSelectedHazard] = useState<any>(null);
  const [hzDismissed, setHzDismissed] = useState<string | null>(null);
  const [rideName, setRideName] = useState<string | null>(null);
  const [zoom, setZoom] = useState(14);

  const cameraRef = useRef<any>(null);
  const serviceRef = useRef<TrackingService | null>(null);
  // Wall-clock ms when this live session started — the hazard card only
  // interrupts for clusters created after this (never pre-existing ones).
  const liveSince = useRef(Date.now());
  useEffect(() => {
    liveSince.current = Date.now();
    setHzDismissed(null);
  }, [groupId]);

  // Tracking lifecycle (Person A, unchanged from the previous MapScreen).
  useEffect(() => {
    if (!userId || !groupId) return;
    if (serviceRef.current) return;

    const ekf = new Ekf({ lat: 0, lng: 0 });
    const sensors = new SensorStream();
    const socket = getLocationSocket();
    const hlc = loadHlc();
    const publisher = new LocationPublisher({ socket, riderId: userId, groupId });
    const service = new TrackingService({ ekf, sensors, publisher, hlc });
    serviceRef.current = service;

    service.start(true).then((started) => {
      if (started) return;
      push('Background location unavailable — using foreground tracking', 'warn');
      return service.start(false).then((fgStarted) => {
        if (!fgStarted) push('Could not start location tracking', 'error');
      });
    }).catch(() => undefined);

    useRidersStore.getState().subscribe(groupId);
    publisher.fetchGroupLastKnown(groupId)
      .then((docs) => useRidersStore.getState().seedRiders(docs))
      .catch(() => undefined);

    const groupService = new GroupService();
    groupService.getGroup(groupId).then((group) => {
      if (group?.name) setRideName(group.name);
    }).catch(() => undefined);
    groupService.getRidePlan(groupId).then((plan) => {
      if (!plan) return;
      const planStore = useRidePlanStore.getState();
      planStore.clearPlan();
      planStore.setStart(plan.start ?? null);
      planStore.setDestination(plan.destination ?? null);
      plan.stops.forEach((s) =>
        planStore.addStop({ id: s.id, label: s.label, lat: s.lat, lng: s.lng, icon: s.icon })
      );
      useStopsStore.getState().syncFromPlan();
    }).catch(() => undefined);

    return () => {
      service.stop().catch(() => undefined);
      serviceRef.current = null;
      useRidersStore.getState().unsubscribe();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, groupId]);

  // Bell dot follows fresh hazard clusters for this group.
  useEffect(() => {
    reportAlerts(activeClusters.map((c) => c.cluster_id));
  }, [activeClusters, reportAlerts]);

  const me = userId ? riders.get(userId) : undefined;
  const myKmh = me ? Math.round(me.location.speed_mps * 3.6) : null;

  const destPoint = useMemo(() => {
    if (destination) return { lat: destination.lat, lng: destination.lng };
    const pts = routeData?.path_points;
    if (pts && pts.length > 0) {
      const last = pts[pts.length - 1];
      return { lat: last[0], lng: last[1] };
    }
    return null;
  }, [destination, routeData]);

  const kmToGo = useMemo(() => {
    if (!me || !destPoint) return null;
    return haversineMeters(me.location.lat, me.location.lng, destPoint.lat, destPoint.lng) / 1000;
  }, [me, destPoint]);

  const etaClock = useMemo(() => {
    if (!routeData) return null;
    const at = new Date(Date.now() + routeData.eta_minutes * 60000);
    let h = at.getHours() % 12;
    if (h === 0) h = 12;
    const m = String(at.getMinutes()).padStart(2, '0');
    const ap = at.getHours() >= 12 ? 'pm' : 'am';
    return `${h}:${m}${ap}`;
  }, [routeData]);

  // Nearest live-session cluster to me (real distance) for the hazard card.
  // Only clusters created after going live interrupt — pre-existing ones
  // stay on the map markers + Alerts screen without popping the card.
  const nearestHazard = useMemo(() => {
    if (!me || activeClusters.length === 0) return null;
    let best: { id: string; type: string; meters: number } | null = null;
    for (const c of activeClusters) {
      if (c.status !== 'active' || c.cluster_id === hzDismissed) continue;
      if (!isLiveHazard(c.created_at_hlc, liveSince.current)) continue;
      const meters = haversineMeters(me.location.lat, me.location.lng, c.centroid_lat, c.centroid_lng);
      if (!best || meters < best.meters) best = { id: c.cluster_id, type: c.hazard_type, meters };
    }
    return best;
  }, [me, activeClusters, hzDismissed]);

  const rerouteAround = useCallback(() => {
    if (!nearestHazard) return;
    if (!avoidHazardTypes.includes(nearestHazard.type)) {
      setAvoidHazardTypes([...avoidHazardTypes, nearestHazard.type]);
    }
    setHzDismissed(nearestHazard.id);
    push('Rerouting around it', 'success');
  }, [nearestHazard, avoidHazardTypes, setAvoidHazardTypes, push]);

  const sendSignal = useCallback((label: string) => {
    try {
      getLocationSocket().emit('signal:send', { group_id: groupId, rider_id: userId ?? '', label });
    } catch {
      // offline — toast still confirms locally
    }
    push(`Signal sent: ${label}`, 'success');
  }, [groupId, userId, push]);

  // Shared arrival label for the rider pills (one real route ETA for all
  // riders — the backend returns a single eta_minutes, never per-rider).
  const arrivalLabel = useMemo(() => {
    if (!routeData) return null;
    const at = new Date(Date.now() + routeData.eta_minutes * 60000);
    let h = at.getHours() % 12;
    if (h === 0) h = 12;
    const m = String(at.getMinutes()).padStart(2, '0');
    return `${h}:${m} ${at.getHours() >= 12 ? 'PM' : 'AM'}`;
  }, [routeData]);

  const zoomBy = (delta: number) => {
    const next = Math.max(4, Math.min(20, zoom + delta));
    setZoom(next);
    try {
      cameraRef.current?.zoomTo?.(next);
    } catch {
      // Camera unavailable (e.g. tests); zoom state still updates.
    }
  };

  const recenter = () => {
    try {
      if (me) cameraRef.current?.moveTo?.([me.location.lng, me.location.lat], 500);
    } catch {
      // ignore
    }
    push('Re-centered on you', 'success');
  };

  const startCountdown = () => {
    if (!lastValidLocation) {
      push('Waiting for your verified position…', 'warn');
      return;
    }
    setCountdownOpen(true);
  };

  const sendSos = useCallback(async () => {
    if (!userId || !groupId || !lastValidLocation) return;
    setCountdownOpen(false);
    try {
      const sosId = await triggerSos(userId, groupId, lastValidLocation.lat, lastValidLocation.lng);
      push('SOS sent to crew + contacts', 'error');
      navigation?.navigate?.('SosActive', { groupId, sosId });
    } catch {
      push('Failed to send SOS', 'error');
    }
  }, [userId, groupId, lastValidLocation, push, navigation]);

  const handleResolveSos = useCallback(async (sosId: string) => {
    if (!groupId) return;
    try {
      await resolveSos(sosId, groupId);
      push('SOS cancelled', 'success');
    } catch {
      push('Failed to cancel SOS', 'error');
    }
  }, [groupId, push]);

  const onSosEventsChange = useCallback((events: ActiveSos[]) => {
    setSosEvents(events);
  }, []);

  if (!groupId) {
    return (
      <View style={styles.noGroup}>
        <Text style={styles.noGroupTitle}>No ride selected</Text>
        <Text style={styles.noGroupSub}>Join or create a group ride to see the live map.</Text>
      </View>
    );
  }

  const riderList = Array.from(riders.entries());

  return (
    <View style={styles.container}>
      <MapboxGL.MapView style={styles.map} styleURL={MapboxGL.StyleURL.Dark}>
        <MapboxGL.Camera
          ref={cameraRef}
          defaultSettings={{ centerCoordinate: [-122.4194, 37.7749], zoomLevel: 14 }}
          followUserLocation
          followUserMode={MapboxGL.UserTrackingMode.FollowWithHeading}
        />
        <MapboxGL.UserLocation showsUserHeadingIndicator />
        <RiderMarkerOverlay groupId={groupId} />
        <HazardOverlayMapLayer groupId={groupId} onHazardPress={setSelectedHazard} />
        <SosOverlayMapLayer groupId={groupId} userId={userId ?? undefined} onSosEventsChange={onSosEventsChange} />
        <RouteOverlay groupId={groupId} />
      </MapboxGL.MapView>

      <FlStatusOverlay />

      {/* Header */}
      <View style={styles.header}>
        <Pressable
          onPress={() => navigation?.goBack?.()}
          accessibilityLabel="Back"
          accessibilityRole="button"
          style={styles.backBtn}
        >
          <Text style={styles.backGlyph}>‹</Text>
        </Pressable>
        <View style={styles.livePill}>
          <View style={styles.pulse} />
          <Text style={styles.livePillText} numberOfLines={1}>
            {(rideName ?? groupId.slice(0, 8)).toUpperCase()}
          </Text>
        </View>
        <Pressable
          onPress={() => navigation?.navigate?.('Alerts')}
          accessibilityLabel="Open alerts"
          accessibilityRole="button"
          style={styles.backBtn}
        >
          <Text style={styles.bellGlyph}>🔔</Text>
          {hasNewAlerts ? <View style={styles.dot} /> : null}
        </Pressable>
      </View>

      <EmberToastStack top={112} />

      {/* Crash-detection status while tracking is armed */}
      {userId && crashDetection ? (
        <View style={styles.crashbar}>
          <View style={styles.pulseGo} />
          <Text style={styles.crashText}>CRASH DETECTION ACTIVE</Text>
        </View>
      ) : null}

      {/* Destination banner in nav mode (real destination + km remaining) */}
      {navMode && destPoint ? (
        <View style={styles.turnBanner}>
          <View style={styles.turnIcon}>
            <Text style={styles.turnGlyph}>➤</Text>
          </View>
          <View style={styles.turnText}>
            <Text style={styles.turnTitle} numberOfLines={1}>
              {destination ? destination.label.split(',')[0] : 'Destination'}
            </Text>
            <Text style={styles.turnSub}>
              {kmToGo != null ? `${kmToGo < 10 ? kmToGo.toFixed(1) : Math.round(kmToGo)} km to go` : 'en route'}
              {connected ? '' : ' · offline'}
            </Text>
          </View>
        </View>
      ) : null}

      {/* Hazard card: nearest active cluster */}
      {nearestHazard ? (
        <View style={styles.hzCard}>
          <View style={styles.hzBox}>
            <Text style={styles.hzTitle}>
              {nearestHazard.type.charAt(0).toUpperCase() + nearestHazard.type.slice(1)} reported ahead
            </Text>
            <Text style={styles.hzSub}>
              {(nearestHazard.meters / 1000).toFixed(1)} km ahead on your route
            </Text>
            <View style={styles.hzRow}>
              <View style={styles.half}>
                <EmberButton title="Dismiss" variant="ghost" onPress={() => setHzDismissed(nearestHazard.id)} accessibilityLabel="Dismiss hazard" />
              </View>
              <View style={styles.half}>
                <EmberButton title="Reroute" onPress={rerouteAround} accessibilityLabel="Reroute around hazard" />
              </View>
            </View>
          </View>
        </View>
      ) : null}

      {selectedHazard ? (
        <View style={styles.hzCard}>
          <HazardOverlayInfoCard
            selectedCluster={selectedHazard}
            onDismiss={() => setSelectedHazard(null)}
            onResolve={async (clusterId: string) => {
              try {
                await resolveHazard(clusterId);
                setSelectedHazard(null);
                push('Hazard resolved', 'success');
              } catch {
                push('Failed to resolve hazard', 'error');
              }
            }}
          />
        </View>
      ) : null}

      <SosOverlayInfoCards
        sosEvents={sosEvents}
        userId={userId ?? ''}
        onResolve={handleResolveSos}
        onNavigate={(lat, lng) => {
          Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`).catch(
            () => push('Could not open Google Maps', 'warn'),
          );
        }}
      />
      <RiderInfoCard />

      {/* Map tools */}
      <View style={styles.mapTools}>
        <Pressable onPress={() => zoomBy(1)} accessibilityLabel="Zoom in" accessibilityRole="button" style={styles.tool}>
          <Text style={styles.toolGlyph}>＋</Text>
        </Pressable>
        <Pressable onPress={() => zoomBy(-1)} accessibilityLabel="Zoom out" accessibilityRole="button" style={styles.tool}>
          <Text style={styles.toolGlyph}>－</Text>
        </Pressable>
        <Pressable onPress={recenter} accessibilityLabel="Re-center on me" accessibilityRole="button" style={styles.tool}>
          <Text style={styles.toolGlyph}>◎</Text>
        </Pressable>
      </View>

      {/* PTT */}
      <Pressable
        onPress={() => setVoiceOpen(true)}
        accessibilityLabel="Open crew intercom"
        accessibilityRole="button"
        style={styles.ptt}
      >
        <Text style={styles.pttGlyph}>🎙</Text>
      </Pressable>

      {/* SOS hold */}
      <View style={styles.sosWrap}>
        <HoldToConfirm onHoldComplete={startCountdown} />
      </View>

      {/* Live panel */}
      <View style={styles.livePanel}>
        <View style={styles.grab} />
        <View style={styles.teleRow}>
          <View style={styles.tele}>
            <Text style={styles.teleValue}>{myKmh != null ? formatSpeedKmh(myKmh, units) : '—'}</Text>
            <Text style={styles.teleLabel}>SPEED</Text>
          </View>
          <View style={styles.tele}>
            <Text style={styles.teleValue}>
              {kmToGo != null ? formatKm(kmToGo, units) : routeData ? formatKm(routeData.distance_km, units) : '—'}
            </Text>
            <Text style={styles.teleLabel}>TO GO</Text>
          </View>
          <View style={styles.tele}>
            <Text style={styles.teleValue}>{etaClock ?? '—'}</Text>
            <Text style={styles.teleLabel}>ETA</Text>
          </View>
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.strip}>
          {riderList.map(([id, entry]) => {
            const lagging = entry.markerState !== 'GREEN';
            return (
              <View key={id} style={styles.pill}>
                <EmberAvatar label={id === userId ? 'You' : id} size={30} />
                <View>
                  <Text style={styles.pillName}>{id === userId ? 'You' : `Rider ${id.slice(-4)}`}</Text>
                  <Text style={[styles.pillMeta, lagging && styles.pillMetaWarn]}>
                    {arrivalLabel
                      ? `ETA ${arrivalLabel}`
                      : formatSpeedKmh(Math.round(entry.location.speed_mps * 3.6), units)}
                  </Text>
                </View>
              </View>
            );
          })}
        </ScrollView>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.sigrow}>
          {QUICK_SIGNALS.map((s) => (
            <Text
              key={s.label}
              style={styles.sigbtn}
              onPress={() => sendSignal(s.label)}
              accessibilityLabel={`Send signal ${s.label}`}
              accessibilityRole="button"
            >
              {s.emoji} {s.label}
            </Text>
          ))}
        </ScrollView>

        <View style={styles.btnRow}>
          <View style={styles.btnFlex}>
            <EmberButton title="⚠️ Hazard" variant="ghost" onPress={() => setHazardOpen(true)} accessibilityLabel="Report hazard" />
          </View>
          <View style={styles.btnFlex}>
            <EmberButton title="Stops" variant="ghost" onPress={() => setStopsOpen(true)} accessibilityLabel="Open stops" />
          </View>
          <View style={styles.btnFlex}>
            <EmberButton
              title="End"
              variant="ghost"
              onPress={() => setEndOpen(true)}
              accessibilityLabel="End ride"
              style={styles.endBtn}
            />
          </View>
        </View>
      </View>

      <HazardSheet visible={hazardOpen} onClose={() => setHazardOpen(false)} />
      <StopsSheet visible={stopsOpen} onClose={() => setStopsOpen(false)} />
      <VoiceSheet visible={voiceOpen} onClose={() => setVoiceOpen(false)} />
      <EndRideSheet
        visible={endOpen}
        groupName={rideName ?? 'this ride'}
        onClose={() => setEndOpen(false)}
        onEnded={() => navigation?.navigate?.('Summary', { groupId })}
      />

      <SosCountdownModal
        visible={countdownOpen}
        contactCount={contactCount}
        onDone={sendSos}
        onCancel={() => {
          setCountdownOpen(false);
          push('SOS cancelled', 'success');
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: EmberColors.bg0 },
  map: { flex: 1 },
  noGroup: { flex: 1, backgroundColor: EmberColors.bg1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32 },
  noGroupTitle: { fontFamily: EmberFonts.display, fontSize: 20, color: EmberColors.t1, marginBottom: 8 },
  noGroupSub: { fontFamily: EmberFonts.ui, fontSize: 14, color: EmberColors.t2, textAlign: 'center' },
  header: { position: 'absolute', top: 58, left: 16, right: 16, flexDirection: 'row', alignItems: 'center', gap: 10, zIndex: 62 },
  backBtn: {
    width: 40, height: 40, borderRadius: 20,
    backgroundColor: 'rgba(10,14,20,0.7)', borderWidth: 1, borderColor: EmberColors.hair,
    justifyContent: 'center', alignItems: 'center',
  },
  backGlyph: { fontSize: 24, color: EmberColors.t1, marginTop: -2 },
  bellGlyph: { fontSize: 18, color: EmberColors.t2 },
  dot: { position: 'absolute', top: 9, right: 10, width: 8, height: 8, borderRadius: 4, backgroundColor: EmberColors.ember },
  livePill: {
    flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6,
    backgroundColor: EmberColors.dangerSoft, borderWidth: 1, borderColor: 'rgba(255,59,92,0.4)',
    borderRadius: EmberRadius.pill, paddingVertical: 6, paddingHorizontal: 11,
  },
  pulse: { width: 7, height: 7, borderRadius: 4, backgroundColor: EmberColors.danger },
  livePillText: { flex: 1, fontFamily: EmberFonts.mono, fontSize: 10, fontWeight: '700', letterSpacing: 1.2, color: EmberColors.danger },
  crashbar: {
    position: 'absolute', top: 112, left: 16, right: 16, zIndex: 61,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9,
    backgroundColor: 'rgba(20,26,14,0.88)', borderWidth: 1, borderColor: 'rgba(47,209,128,0.4)',
    borderRadius: EmberRadius.pill, paddingVertical: 10,
  },
  pulseGo: { width: 8, height: 8, borderRadius: 4, backgroundColor: EmberColors.go },
  crashText: { fontFamily: EmberFonts.mono, fontSize: 10.5, fontWeight: '700', letterSpacing: 1.2, color: EmberColors.go },
  turnBanner: {
    position: 'absolute', top: 112, left: 16, right: 16, zIndex: 61,
    flexDirection: 'row', gap: 14, alignItems: 'center',
    backgroundColor: EmberColors.bg2, borderWidth: 1, borderColor: EmberColors.hair2,
    borderRadius: EmberRadius.lg, padding: 14,
  },
  turnIcon: { width: 46, height: 46, borderRadius: 14, backgroundColor: EmberColors.emberSoft, justifyContent: 'center', alignItems: 'center' },
  turnGlyph: { fontSize: 22, color: EmberColors.ember },
  turnText: { flex: 1 },
  turnTitle: { fontFamily: EmberFonts.display, fontSize: 21, color: EmberColors.t1 },
  turnSub: { fontFamily: EmberFonts.ui, fontSize: 12.5, color: EmberColors.t2, marginTop: 2 },
  hzCard: { position: 'absolute', left: 14, right: 14, top: 200, zIndex: 60 },
  hzBox: { backgroundColor: 'rgba(16,23,34,0.94)', borderWidth: 1, borderColor: 'rgba(255,176,32,0.5)', borderRadius: EmberRadius.xl, padding: 16 },
  hzTitle: { fontFamily: EmberFonts.uiSemiBold, fontSize: 13.5, color: EmberColors.t1 },
  hzSub: { fontFamily: EmberFonts.ui, fontSize: 11.5, color: EmberColors.t2, marginTop: 2 },
  hzRow: { flexDirection: 'row', gap: 8, marginTop: 12 },
  half: { flex: 1 },
  mapTools: { position: 'absolute', right: 14, top: 300, zIndex: 60, gap: 10 },
  tool: {
    width: 44, height: 44, borderRadius: 22,
    backgroundColor: 'rgba(16,23,34,0.9)', borderWidth: 1, borderColor: EmberColors.hair2,
    justifyContent: 'center', alignItems: 'center',
  },
  toolGlyph: { fontSize: 18, color: EmberColors.t1 },
  ptt: {
    position: 'absolute', left: 16, bottom: 330, zIndex: 60,
    width: 64, height: 64, borderRadius: 32,
    backgroundColor: 'rgba(16,23,34,0.9)', borderWidth: 1.5, borderColor: EmberColors.hair2,
    justifyContent: 'center', alignItems: 'center',
  },
  pttGlyph: { fontSize: 26 },
  sosWrap: { position: 'absolute', right: 14, bottom: 356, zIndex: 60 },
  livePanel: {
    position: 'absolute', left: 0, right: 0, bottom: 0, zIndex: 65,
    backgroundColor: 'rgba(10,14,20,0.94)', borderTopWidth: 1, borderTopColor: EmberColors.hair2,
    borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingHorizontal: 20, paddingBottom: 24, paddingTop: 10,
  },
  grab: { width: 44, height: 5, borderRadius: 3, backgroundColor: EmberColors.hair2, alignSelf: 'center', marginBottom: 10 },
  teleRow: { flexDirection: 'row', justifyContent: 'space-around', textAlign: 'center' },
  tele: { alignItems: 'center' },
  teleValue: { fontFamily: EmberFonts.display, fontSize: 21, fontWeight: '700', color: EmberColors.t1 },
  teleUnit: { fontSize: 11, color: EmberColors.t3 },
  teleLabel: { fontFamily: EmberFonts.mono, fontSize: 9, letterSpacing: 1.2, color: EmberColors.t3, marginTop: 2 },
  strip: { gap: 10, marginTop: 12, paddingBottom: 4 },
  pill: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    backgroundColor: 'rgba(16,23,34,0.92)', borderWidth: 1, borderColor: EmberColors.hair2,
    borderRadius: EmberRadius.pill, paddingLeft: 6, paddingRight: 12, paddingVertical: 6, marginRight: 10,
  },
  pillName: { fontFamily: EmberFonts.uiSemiBold, fontSize: 12.5, color: EmberColors.t1 },
  pillMeta: { fontFamily: EmberFonts.mono, fontSize: 10.5, color: EmberColors.go, marginTop: 1 },
  pillMetaWarn: { color: EmberColors.warn },
  sigrow: { gap: 8, marginVertical: 12, paddingBottom: 4, paddingRight: 4 },
  sigbtn: {
    fontFamily: EmberFonts.uiSemiBold,
    fontSize: 12.5,
    fontWeight: '600',
    color: EmberColors.t1,
    backgroundColor: EmberColors.bg3,
    borderWidth: 1,
    borderColor: EmberColors.hair2,
    borderRadius: EmberRadius.pill,
    paddingVertical: 11,
    paddingHorizontal: 15,
    overflow: 'hidden',
  },
  btnRow: { flexDirection: 'row', gap: 10, marginTop: 12 },
  btnFlex: { flex: 1 },
  endBtn: { backgroundColor: EmberColors.bg3 },
});
