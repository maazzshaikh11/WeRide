/**
 * HistoryScreen — Ember history (prototype v-history).
 * Stats row (TOTAL KM unavailable → "—", RIDES from the real route,
 * CITIES unavailable → "—"), the live ride card from the real route
 * store (tap → RideDetail), and the honest empty state — no completed-
 * ride backend exists.
 */
import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAppStore } from '../store/appStore';
import { useRidersStore } from '../store/ridersStore';
import { useRouteStore } from '@routing/client/routeStore';
import { EmberColors, EmberFonts, EmberRadius } from '../theme/ember';
import EmberCard from '../components/ember/EmberCard';
import { useUnits, formatKm } from '../utils/units';

export default function HistoryScreen({ navigation }: any) {
  const route = useRouteStore((s) => s.route);
  const riders = useRidersStore((s) => s.riders);
  const groupId = useAppStore((s) => s.groupId);
  const units = useUnits();
  const hasActiveRide = route != null;

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.topbar}>
        <View>
          <Text style={styles.title}>Ride History</Text>
          <Text style={styles.sub}>EVERY RIDE, LOGGED</Text>
        </View>
      </View>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.statsRow}>
          <View style={styles.statBox}>
            <Text style={styles.statValue}>—</Text>
            <Text style={styles.statLabel}>TOTAL KM</Text>
          </View>
          <View style={styles.statBox}>
            <Text style={styles.statValue}>{hasActiveRide ? '1' : '0'}</Text>
            <Text style={styles.statLabel}>RIDES</Text>
          </View>
          <View style={styles.statBox}>
            <Text style={styles.statValue}>—</Text>
            <Text style={styles.statLabel}>CITIES</Text>
          </View>
        </View>

        {hasActiveRide ? (
          <Pressable
            onPress={() => navigation?.navigate?.('RideDetail')}
            accessibilityLabel="Open active ride detail"
            accessibilityRole="button"
          >
            <EmberCard style={styles.card}>
              <View style={styles.cardHead}>
                <View>
                  <Text style={styles.cardName}>Ride {groupId?.slice(0, 8) ?? ''}</Text>
                  <Text style={styles.cardMeta}>
                    In progress · {formatKm(route.distance_km, units)} · {Math.round(route.eta_minutes)} min ETA · {riders.size} riders
                  </Text>
                </View>
                <Text style={styles.score}>{Math.round(route.safety_score * 100)}</Text>
              </View>
            </EmberCard>
          </Pressable>
        ) : null}

        {!hasActiveRide && (
          <Text style={styles.empty}>Your ride history will appear here after you complete your first ride.</Text>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: EmberColors.bg1 },
  topbar: { paddingHorizontal: 20, paddingTop: 12, paddingBottom: 10 },
  title: { fontFamily: EmberFonts.display, fontSize: 24, color: EmberColors.t1 },
  sub: { fontFamily: EmberFonts.mono, fontSize: 10, letterSpacing: 1.8, color: EmberColors.t3, marginTop: 2 },
  content: { paddingHorizontal: 20, paddingBottom: 30 },
  statsRow: { flexDirection: 'row', gap: 8, marginBottom: 16 },
  statBox: {
    flex: 1, backgroundColor: EmberColors.bg2, borderWidth: 1, borderColor: EmberColors.hair,
    borderRadius: EmberRadius.lg, padding: 10, alignItems: 'center',
  },
  statValue: { fontFamily: EmberFonts.display, fontSize: 22, color: EmberColors.ember },
  statLabel: { fontFamily: EmberFonts.ui, fontSize: 8, color: EmberColors.t3, marginTop: 2, letterSpacing: 0.5 },
  card: { marginBottom: 10 },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  cardName: { fontFamily: EmberFonts.uiSemiBold, fontSize: 14.5, color: EmberColors.t1 },
  cardMeta: { fontFamily: EmberFonts.mono, fontSize: 12, color: EmberColors.t3, marginTop: 3 },
  score: { fontFamily: EmberFonts.mono, fontSize: 18, fontWeight: '700', color: EmberColors.go, marginLeft: 'auto' },
  empty: {
    fontFamily: EmberFonts.ui, fontSize: 13, color: EmberColors.t3,
    textAlign: 'center', marginTop: 48, paddingHorizontal: 20, lineHeight: 19,
  },
});
