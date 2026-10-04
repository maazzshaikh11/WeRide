/**
 * AlertsScreen — Ember alerts (prototype v-alerts, bell-only, no tab).
 * Live cards from the REAL subscribeToHazardClusters: Now (active, tap →
 * Live) + Earlier (resolved). Report chips call the real submit flow.
 * Opening marks the bell dot seen. When hazardAlerts is off in Settings,
 * the subscription stays down and a paused note shows instead.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { HazardCluster } from '@app/models/hazardCluster';
import { subscribeToHazardClusters, submitHazardReport, triggerClustering } from '@hazard/services/hazardService';
import { useAppStore } from '../store/appStore';
import { useRidersStore } from '../store/ridersStore';
import { useRouteStore } from '@routing/client/routeStore';
import { useToastStore } from '../store/toastStore';
import { useAlertDotStore } from '../store/alertDotStore';
import { useSettingsStore } from '../store/settingsStore';
import { haversineMeters } from '../utils/geoUtils';
import { EmberColors, EmberFonts, EmberRadius } from '../theme/ember';
import EmberCard from '../components/ember/EmberCard';
import EmberTopbar from '../components/ember/EmberTopbar';

const CHIPS = [
  { emoji: '🕳️', label: 'Pothole', type: 'pothole' as const },
  { emoji: '🐄', label: 'Animal', type: 'other' as const },
  { emoji: '👮', label: 'Checkpoint', type: 'other' as const },
  { emoji: '🌧️', label: 'Rain', type: 'other' as const },
];

function timeAgo(hlcOrIso: string | undefined): string {
  if (!hlcOrIso) return '';
  const physical = Number(hlcOrIso.split(':')[0]);
  if (!Number.isFinite(physical) || physical <= 0) return '';
  const mins = Math.max(0, Math.round((Date.now() - physical) / 60000));
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  return `${Math.round(mins / 60)}h ago`;
}

export default function AlertsScreen({ navigation }: any) {
  const groupId = useAppStore((s) => s.groupId);
  const userId = useAppStore((s) => s.userId);
  const riders = useRidersStore((s) => s.riders);
  const currentLocation = useRouteStore((s) => s.currentLocation);
  const hazardAlerts = useSettingsStore((s) => s.hazardAlerts);
  const push = useToastStore((s) => s.push);
  const markSeen = useAlertDotStore((s) => s.markSeen);
  const [clusters, setClusters] = useState<HazardCluster[]>([]);

  useEffect(() => {
    markSeen();
  }, [markSeen]);

  useEffect(() => {
    if (!groupId || !hazardAlerts) {
      setClusters([]);
      return;
    }
    return subscribeToHazardClusters(groupId, setClusters);
  }, [groupId, hazardAlerts]);

  const now = useMemo(() => clusters.filter((c) => c.status === 'active'), [clusters]);
  const earlier = useMemo(() => clusters.filter((c) => c.status !== 'active'), [clusters]);

  const report = async (chip: (typeof CHIPS)[number]) => {
    if (!groupId || !userId) return;
    const loc = currentLocation ?? riders.get(userId)?.location ?? null;
    if (loc == null) {
      push('Location not available yet — try again', 'warn');
      return;
    }
    try {
      const { queued } = await submitHazardReport(chip.type, loc.lat, loc.lng, userId, groupId, loc.timestamp_hlc);
      await triggerClustering(groupId);
      push(queued ? 'Hazard queued — will sync when online' : 'Hazard reported', queued ? 'warn' : 'success');
    } catch {
      push('Could not submit hazard — please try again', 'error');
    }
  };

  const card = (c: HazardCluster, live: boolean) => {
    const ago = timeAgo(c.created_at_hlc);
    const dist =
      currentLocation != null
        ? `${(haversineMeters(currentLocation.lat, currentLocation.lng, c.centroid_lat, c.centroid_lng) / 1000).toFixed(1)} km ahead`
        : `${c.report_count} report${c.report_count !== 1 ? 's' : ''}`;
    const meta = [dist, ago].filter(Boolean).join(' · ');
    const title = `${c.hazard_type.charAt(0).toUpperCase() + c.hazard_type.slice(1)}${c.status === 'resolved' ? ' (Resolved)' : ''}`;
    const body = (
      <View style={styles.cardRow}>
        <View style={[styles.cardIcon, live ? styles.cardIconWarn : styles.cardIconDim]}>
          <Text style={styles.cardGlyph}>{live ? '⚠' : '✓'}</Text>
        </View>
        <View style={styles.cardText}>
          <Text style={styles.cardTitle}>{title}</Text>
          <Text style={styles.cardMeta}>{meta}</Text>
        </View>
      </View>
    );
    return live ? (
      <Pressable
        key={c.cluster_id}
        onPress={() => navigation?.navigate?.('Live', { groupId })}
        accessibilityLabel={`Open live map for ${title}`}
        accessibilityRole="button"
      >
        <EmberCard style={[styles.card, styles.cardLive]}>{body}</EmberCard>
      </Pressable>
    ) : (
      <EmberCard key={c.cluster_id} style={styles.card}>{body}</EmberCard>
    );
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <EmberTopbar title="Road Alerts" sub="STAY AWARE" onBack={() => navigation?.goBack?.()} />
      <ScrollView contentContainerStyle={styles.content}>
        {!hazardAlerts ? (
          <Text style={styles.paused}>Hazard alerts are paused in Settings — nothing is listening right now.</Text>
        ) : null}
        <Text style={styles.klabel}>REPORT</Text>
        <View style={styles.chipRow}>
          {CHIPS.map((chip) => (
            <Text
              key={chip.label}
              style={styles.chip}
              onPress={() => report(chip)}
              accessibilityLabel={`Report ${chip.label}`}
              accessibilityRole="button"
            >
              {chip.emoji} {chip.label}
            </Text>
          ))}
        </View>
        <Text style={styles.klabel}>NOW</Text>
        {now.length === 0 ? <Text style={styles.empty}>No active alerts.</Text> : now.map((c) => card(c, true))}
        <Text style={styles.klabel}>EARLIER</Text>
        {earlier.length === 0 ? <Text style={styles.empty}>Nothing earlier.</Text> : earlier.map((c) => card(c, false))}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: EmberColors.bg1 },
  content: { paddingHorizontal: 20, paddingBottom: 30 },
  paused: { fontFamily: EmberFonts.ui, fontSize: 13, color: EmberColors.warn, marginBottom: 6 },
  klabel: {
    fontFamily: EmberFonts.mono, fontSize: 10, letterSpacing: 1.8, color: EmberColors.t3,
    textTransform: 'uppercase', marginTop: 18, marginBottom: 10,
  },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    fontFamily: EmberFonts.uiSemiBold, fontSize: 12.5, color: EmberColors.t1,
    backgroundColor: EmberColors.bg2, borderWidth: 1, borderColor: EmberColors.hair2,
    borderRadius: EmberRadius.pill, paddingVertical: 10, paddingHorizontal: 14, overflow: 'hidden',
  },
  card: { marginBottom: 10 },
  cardLive: { borderColor: 'rgba(255,176,32,0.5)' },
  cardRow: { flexDirection: 'row', gap: 12, alignItems: 'center' },
  cardIcon: { width: 42, height: 42, borderRadius: 12, justifyContent: 'center', alignItems: 'center' },
  cardIconWarn: { backgroundColor: EmberColors.warnSoft },
  cardIconDim: { backgroundColor: EmberColors.bg3 },
  cardGlyph: { fontSize: 20, color: EmberColors.warn },
  cardText: { flex: 1 },
  cardTitle: { fontFamily: EmberFonts.uiSemiBold, fontSize: 14, color: EmberColors.t1 },
  cardMeta: { fontFamily: EmberFonts.mono, fontSize: 12, color: EmberColors.t3, marginTop: 3 },
  empty: { fontFamily: EmberFonts.ui, fontSize: 13, color: EmberColors.t3, marginBottom: 6 },
});
