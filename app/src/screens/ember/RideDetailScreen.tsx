/**
 * RideDetailScreen — Ember ride detail (prototype v-rdetail).
 * Route line from the REAL path_points on a Mapbox map; replay slider
 * steps a marker along those REAL points; stats + rider rows from the
 * real route store + ridersStore. Honest empty state when no route.
 */
import React, { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import MapboxGL from '@rnmapbox/maps';
import { MAPBOX_TOKEN } from '@env';
import { useRidersStore } from '../../store/ridersStore';
import { useRouteStore } from '@routing/client/routeStore';
import { EmberColors, EmberFonts, EmberRadius } from '../../theme/ember';
import EmberButton from '../../components/ember/EmberButton';
import EmberCard from '../../components/ember/EmberCard';
import EmberTopbar from '../../components/ember/EmberTopbar';
import { EmberAvatar } from '../../components/ember/EmberAvatar';
import { useUnits, formatKm, formatSpeedKmh } from '../../utils/units';

MapboxGL.setAccessToken(MAPBOX_TOKEN ?? '');

function pointAt(path: number[][], t: number): [number, number] | null {
  if (path.length === 0) return null;
  const clamped = Math.max(0, Math.min(1, t));
  const segs: number[] = [];
  let total = 0;
  for (let i = 0; i < path.length - 1; i++) {
    const dx = path[i + 1][1] - path[i][1];
    const dy = path[i + 1][0] - path[i][0];
    const l = Math.hypot(dx, dy);
    segs.push(l);
    total += l;
  }
  if (total === 0) return [path[0][1], path[0][0]];
  let d = clamped * total;
  for (let i = 0; i < segs.length; i++) {
    if (d <= segs[i] || i === segs.length - 1) {
      const f = segs[i] ? d / segs[i] : 0;
      const lat = path[i][0] + (path[i + 1][0] - path[i][0]) * f;
      const lng = path[i][1] + (path[i + 1][1] - path[i][1]) * f;
      return [lng, lat];
    }
    d -= segs[i];
  }
  const last = path[path.length - 1];
  return [last[1], last[0]];
}

export default function RideDetailScreen({ navigation }: any) {
  const route = useRouteStore((s) => s.route);
  const riders = useRidersStore((s) => s.riders);
  const units = useUnits();
  const [replay, setReplay] = useState(0);

  const path = useMemo(() => route?.path_points ?? [], [route]);
  const replayPoint = useMemo(() => pointAt(path, replay / 100), [path, replay]);
  const lineFeature = useMemo(
    () => ({
      type: 'FeatureCollection' as const,
      features: [
        {
          type: 'Feature' as const,
          properties: {},
          geometry: { type: 'LineString' as const, coordinates: path.map((p) => [p[1], p[0]]) },
        },
      ],
    }),
    [path],
  );

  if (!route || path.length === 0) {
    return (
      <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
        <EmberTopbar title="Ride detail" onBack={() => navigation?.goBack?.()} />
        <Text style={styles.empty}>No route data for this ride yet.</Text>
      </SafeAreaView>
    );
  }

  const safety = Math.round(route.safety_score * 100);
  const riderList = Array.from(riders.keys());

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <EmberTopbar title="Ride detail" onBack={() => navigation?.goBack?.()} />
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.mapWrap}>
          <MapboxGL.MapView style={styles.map} styleURL={MapboxGL.StyleURL.Dark}>
            <MapboxGL.Camera
              defaultSettings={{
                centerCoordinate: replayPoint ?? [path[0][1], path[0][0]],
                zoomLevel: 12,
              }}
            />
            <MapboxGL.ShapeSource id="rd-route" shape={lineFeature}>
              <MapboxGL.LineLayer id="rd-line" style={{ lineColor: EmberColors.ember, lineWidth: 5 }} />
            </MapboxGL.ShapeSource>
            {replayPoint ? (
              <MapboxGL.ShapeSource
                id="rd-replay"
                shape={{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: replayPoint } }}
              >
                <MapboxGL.CircleLayer id="rd-dot" style={{ circleColor: '#FFFFFF', circleRadius: 8 }} />
              </MapboxGL.ShapeSource>
            ) : null}
          </MapboxGL.MapView>
        </View>

        <EmberCard style={styles.replay}>
          <View style={styles.replayHead}>
            <Text style={styles.replayTitle}>Route replay</Text>
            <Text style={styles.replayPct}>{replay}%</Text>
          </View>
          <View style={styles.stepRow}>
            <Text style={styles.step} onPress={() => setReplay((r) => Math.max(0, r - 10))} accessibilityLabel="Replay back" accessibilityRole="button">−10</Text>
            <Text style={styles.step} onPress={() => setReplay((r) => Math.min(100, r + 10))} accessibilityLabel="Replay forward" accessibilityRole="button">＋10</Text>
          </View>
        </EmberCard>

        <View style={styles.statRow}>
          <View style={styles.stat}>
            <Text style={styles.statValue}>{formatKm(route.distance_km, units)}</Text>
            <Text style={styles.statLabel}>DISTANCE</Text>
          </View>
          <View style={styles.stat}>
            <Text style={styles.statValue}>{Math.round(route.eta_minutes)}<Text style={styles.unit}> min</Text></Text>
            <Text style={styles.statLabel}>ETA</Text>
          </View>
          <View style={styles.stat}>
            <Text style={[styles.statValue, styles.go]}>{safety}</Text>
            <Text style={styles.statLabel}>SAFETY</Text>
          </View>
        </View>

        <Text style={styles.klabel}>RIDERS</Text>
        <EmberCard style={styles.riders}>
          {riderList.length === 0 ? <Text style={styles.empty2}>No rider positions recorded.</Text> : null}
          {riderList.map((id, i) => (
            <View key={id} style={[styles.mrow, i === riderList.length - 1 && styles.mrowLast]}>
              <EmberAvatar label={id} size={38} />
              <View style={styles.mt}>
                <Text style={styles.mname}>Rider {id.slice(-4)}</Text>
                <Text style={styles.msub}>{formatSpeedKmh((riders.get(id)?.location.speed_mps ?? 0) * 3.6, units).toUpperCase()}</Text>
              </View>
            </View>
          ))}
        </EmberCard>

        <View style={styles.cta}>
          <EmberButton
            title="Ride this route again"
            variant="ghost"
            onPress={() => navigation?.navigate?.('Plan')}
            accessibilityLabel="Ride this route again"
          />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: EmberColors.bg1 },
  content: { paddingHorizontal: 20, paddingBottom: 30 },
  mapWrap: { height: 200, borderRadius: EmberRadius.xl, overflow: 'hidden', borderWidth: 1, borderColor: EmberColors.hair, marginTop: 12 },
  map: { flex: 1 },
  replay: { marginTop: 12 },
  replayHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  replayTitle: { fontFamily: EmberFonts.uiSemiBold, fontSize: 13.5, color: EmberColors.t1 },
  replayPct: { fontFamily: EmberFonts.mono, fontSize: 12, color: EmberColors.t3 },
  stepRow: { flexDirection: 'row', gap: 10, marginTop: 10 },
  step: {
    flex: 1, textAlign: 'center', fontFamily: EmberFonts.mono, fontSize: 13, color: EmberColors.ember,
    backgroundColor: EmberColors.emberSoft, borderWidth: 1, borderColor: EmberColors.ember,
    borderRadius: EmberRadius.md, paddingVertical: 10, overflow: 'hidden',
  },
  statRow: { flexDirection: 'row', gap: 10, marginTop: 14 },
  stat: {
    flex: 1, backgroundColor: EmberColors.bg2, borderWidth: 1, borderColor: EmberColors.hair,
    borderRadius: EmberRadius.lg, padding: 12, alignItems: 'center',
  },
  statValue: { fontFamily: EmberFonts.mono, fontSize: 15, fontWeight: '700', color: EmberColors.t1 },
  go: { color: EmberColors.go },
  unit: { fontSize: 11, color: EmberColors.t3 },
  statLabel: { fontFamily: EmberFonts.mono, fontSize: 10, letterSpacing: 1, color: EmberColors.t3, marginTop: 2 },
  klabel: {
    fontFamily: EmberFonts.mono, fontSize: 10, letterSpacing: 1.8, color: EmberColors.t3,
    textTransform: 'uppercase', marginTop: 18, marginBottom: 10,
  },
  riders: { paddingHorizontal: 16, paddingVertical: 6 },
  mrow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: EmberColors.hair },
  mrowLast: { borderBottomWidth: 0 },
  mt: { flex: 1 },
  mname: { fontFamily: EmberFonts.uiSemiBold, fontSize: 13.5, color: EmberColors.t1 },
  msub: { fontFamily: EmberFonts.mono, fontSize: 11.5, color: EmberColors.t3, marginTop: 2 },
  cta: { marginTop: 14 },
  empty: { fontFamily: EmberFonts.ui, fontSize: 13, color: EmberColors.t3, textAlign: 'center', marginTop: 40 },
  empty2: { fontFamily: EmberFonts.ui, fontSize: 13, color: EmberColors.t3, paddingVertical: 8 },
});
