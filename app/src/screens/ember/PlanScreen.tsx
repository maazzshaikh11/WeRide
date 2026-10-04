/**
 * PlanScreen — Ember route planner (prototype v-plan).
 * Destination search via the real geocoder; the three option cards are
 * three REAL POST /route calls with different avoid_hazard_types
 * (standard / avoid major / avoid all), each showing its real
 * distance/ETA/safety. Confirm saves the destination to the ride plan
 * (drives RouteOverlay) and opens the ride-mode fork.
 */
import React, { useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ROUTING_URL } from '@env';
import { RoutingClient } from '@routing/client/routingClient';
import { RouteResponse } from '@app/models/routeResponse';
import { useAppStore } from '../../store/appStore';
import { useRouteStore } from '@routing/client/routeStore';
import { useRidePlanStore } from '../../store/ridePlanStore';
import { useStopsStore } from '../../store/stopsStore';
import { useToastStore } from '../../store/toastStore';
import { GeoResult, geocodeSearch } from '../../utils/geocode';
import { useUnits, formatKm } from '../../utils/units';
import { EmberColors, EmberFonts, EmberRadius } from '../../theme/ember';
import EmberButton from '../../components/ember/EmberButton';
import EmberCard from '../../components/ember/EmberCard';
import EmberTopbar from '../../components/ember/EmberTopbar';
import RideItSheet, { RideMode } from './sheets/RideItSheet';

interface Option {
  key: string;
  label: string;
  detail: string;
  route: RouteResponse;
}

const VARIANTS: { key: string; label: string; avoid: string[] }[] = [
  { key: 'standard', label: 'Standard', avoid: [] },
  { key: 'major', label: 'Avoid major hazards', avoid: ['accident', 'oil_spill'] },
  { key: 'all', label: 'Avoid all hazards', avoid: ['accident', 'oil_spill', 'debris', 'pothole', 'other'] },
];

function safetyColor(score: number): string {
  if (score >= 0.7) return EmberColors.go;
  if (score >= 0.4) return EmberColors.warn;
  return EmberColors.danger;
}

export default function PlanScreen({ navigation, route }: any) {
  const paramGroup: string | undefined = route?.params?.groupId;
  const storeGroupId = useAppStore((s) => s.groupId);
  const groupId = paramGroup ?? storeGroupId;
  const userId = useAppStore((s) => s.userId);
  const currentLocation = useRouteStore((s) => s.currentLocation);
  const lastValidLocation = useRouteStore((s) => s.lastValidLocation);
  const activeClusters = useRouteStore((s) => s.activeClusters);
  const setDestination = useRidePlanStore((s) => s.setDestination);
  const units = useUnits();
  const push = useToastStore((s) => s.push);

  const [query, setQuery] = useState('');
  const [results, setResults] = useState<GeoResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [picked, setPicked] = useState<GeoResult | null>(null);
  const [options, setOptions] = useState<Option[]>([]);
  const [loadingOptions, setLoadingOptions] = useState(false);
  const [selected, setSelected] = useState(0);
  const [forkOpen, setForkOpen] = useState(false);

  const search = async () => {
    if (query.trim().length < 3) {
      push('Type at least 3 characters to search', 'warn');
      return;
    }
    setSearching(true);
    try {
      setResults(await geocodeSearch(query.trim(), 5));
    } catch {
      push('Place search failed', 'error');
    } finally {
      setSearching(false);
    }
  };

  const fetchOptions = async (dest: GeoResult) => {
    const origin = currentLocation ?? lastValidLocation;
    if (!groupId || !origin) {
      push('Waiting for your verified position…', 'warn');
      return;
    }
    setLoadingOptions(true);
    try {
      const client = new RoutingClient({ baseUrl: ROUTING_URL || 'http://10.0.2.2:3000' });
      const hazards = activeClusters.map((c) => ({
        centroid_lat: c.centroid_lat,
        centroid_lng: c.centroid_lng,
        hazard_type: c.hazard_type,
        hazard_score: c.hazard_score,
      }));
      const found: Option[] = [];
      for (const v of VARIANTS) {
        const res = await client.requestRoute({
          group_id: groupId,
          origin: { lat: origin.lat, lng: origin.lng },
          destination: { lat: dest.lat, lng: dest.lng },
          avoid_hazard_types: v.avoid,
          active_hazards: hazards,
        });
        const mins = Math.round(res.eta_minutes);
        found.push({
          key: v.key,
          label: v.label,
          detail: `${formatKm(res.distance_km, units).toUpperCase()} · ${mins >= 60 ? `${Math.floor(mins / 60)} HR ${mins % 60} MIN` : `${mins} MIN`}`,
          route: res,
        });
      }
      setOptions(found);
      setSelected(0);
    } catch {
      push('Route request failed — is the routing server up?', 'error');
    } finally {
      setLoadingOptions(false);
    }
  };

  const pick = (dest: GeoResult) => {
    setPicked(dest);
    setResults([]);
    setQuery(dest.label);
    fetchOptions(dest);
  };

  const confirm = () => {
    if (!picked || options.length === 0) return;
    setDestination(picked);
    useStopsStore.getState().syncFromPlan();
    setForkOpen(true);
  };

  const goLive = (mode: RideMode) => {
    setForkOpen(false);
    if (userId && groupId) useAppStore.getState().setGroupId(groupId);
    navigation.navigate('Live', { groupId, mode });
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <EmberTopbar title="Plan route" sub={groupId ? groupId.slice(0, 8).toUpperCase() : ''} onBack={() => navigation.goBack()} />
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.klabel}>DESTINATION</Text>
        <View style={styles.searchRow}>
          <TextInput
            style={[styles.field, styles.searchField]}
            placeholder="Where to?"
            placeholderTextColor={EmberColors.t3}
            value={query}
            onChangeText={setQuery}
            onSubmitEditing={search}
            returnKeyType="search"
            accessibilityLabel="Destination input"
          />
          <EmberButton title="Go" variant="ghost" onPress={search} accessibilityLabel="Search places" />
        </View>
        {searching ? <ActivityIndicator color={EmberColors.ember} style={styles.loader} /> : null}
        {results.map((r) => (
          <Text
            key={`${r.lat},${r.lng}`}
            style={styles.result}
            onPress={() => pick(r)}
            accessibilityLabel={`Destination ${r.label}`}
            accessibilityRole="button"
          >
            📍 {r.label}
          </Text>
        ))}

        {picked ? (
          <>
            <Text style={styles.klabel}>{options.length > 0 ? `${options.length} ROUTES FOUND` : 'FINDING ROUTES…'}</Text>
            {loadingOptions ? <ActivityIndicator color={EmberColors.ember} style={styles.loader} /> : null}
            {options.map((o, i) => {
              const pct = Math.round(o.route.safety_score * 100);
              const color = safetyColor(o.route.safety_score);
              const on = i === selected;
              return (
                <EmberCard key={o.key} style={[styles.opt, on && styles.optOn]}>
                  <Text onPress={() => setSelected(i)} accessibilityLabel={`Route option ${o.label}`} accessibilityRole="button">
                    <Text style={styles.optTitle}>{o.label}{'\n'}</Text>
                    <Text style={styles.optDetail}>{o.detail}</Text>
                  </Text>
                  <View style={styles.optFoot}>
                    <View style={styles.bar}>
                      <View style={[styles.barFill, { width: `${pct}%`, backgroundColor: color }]} />
                    </View>
                    <Text style={[styles.score, { color }]}>{pct}</Text>
                  </View>
                </EmberCard>
              );
            })}
            {options.length > 0 ? (
              <View style={styles.cta}>
                <EmberButton title="Confirm route" onPress={confirm} accessibilityLabel="Confirm route" />
              </View>
            ) : null}
          </>
        ) : null}
      </ScrollView>
      <RideItSheet
        visible={forkOpen}
        groupName={picked?.label.split(',')[0] ?? 'Ride'}
        onClose={() => setForkOpen(false)}
        onPick={goLive}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: EmberColors.bg1 },
  content: { paddingHorizontal: 20, paddingBottom: 30 },
  klabel: {
    fontFamily: EmberFonts.mono,
    fontSize: 10,
    letterSpacing: 1.8,
    color: EmberColors.t3,
    textTransform: 'uppercase',
    marginTop: 18,
    marginBottom: 10,
  },
  searchRow: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  field: {
    backgroundColor: EmberColors.bg2,
    borderWidth: 1,
    borderColor: EmberColors.hair2,
    borderRadius: EmberRadius.lg,
    paddingVertical: 15,
    paddingHorizontal: 16,
    fontFamily: EmberFonts.ui,
    fontSize: 15,
    color: EmberColors.t1,
  },
  searchField: { flex: 1 },
  loader: { marginTop: 12 },
  result: {
    fontFamily: EmberFonts.ui,
    fontSize: 14,
    color: EmberColors.t1,
    backgroundColor: EmberColors.bg2,
    borderWidth: 1,
    borderColor: EmberColors.hair,
    borderRadius: EmberRadius.lg,
    padding: 14,
    marginTop: 8,
    overflow: 'hidden',
  },
  opt: { marginBottom: 10 },
  optOn: { borderColor: EmberColors.ember, backgroundColor: 'rgba(255,77,0,0.07)' },
  optTitle: { fontFamily: EmberFonts.uiSemiBold, fontSize: 14.5, color: EmberColors.t1 },
  optDetail: { fontFamily: EmberFonts.mono, fontSize: 12, color: EmberColors.t3 },
  optFoot: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 10 },
  bar: { flex: 1, height: 6, borderRadius: 4, backgroundColor: EmberColors.bg3, overflow: 'hidden' },
  barFill: { height: '100%', borderRadius: 4 },
  score: { fontFamily: EmberFonts.mono, fontSize: 20, fontWeight: '700' },
  cta: { marginTop: 14 },
});
