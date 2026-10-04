/**
 * SummaryScreen — Ember ride summary (prototype v-summary).
 * Distance / duration / safety all come from the REAL route store +
 * session clock. Route rating is local UI state (no rating endpoint
 * exists — the stars acknowledge locally instead of faking a submit).
 */
import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAppStore } from '../../store/appStore';
import { useRouteStore } from '@routing/client/routeStore';
import { useToastStore } from '../../store/toastStore';
import { EmberColors, EmberFonts, EmberRadius } from '../../theme/ember';
import EmberButton from '../../components/ember/EmberButton';
import EmberTopbar from '../../components/ember/EmberTopbar';
import { useUnits, formatKm, formatSpeedKmh } from '../../utils/units';

export default function SummaryScreen({ navigation, route }: any) {
  const paramGroup: string | undefined = route?.params?.groupId;
  const storeGroupId = useAppStore((s) => s.groupId);
  const groupId = paramGroup ?? storeGroupId;
  const rideStartedAt = useAppStore((s) => s.rideStartedAt);
  const routeData = useRouteStore((s) => s.route);
  const push = useToastStore((s) => s.push);
  const units = useUnits();
  const [stars, setStars] = useState(0);

  const mins = rideStartedAt ? Math.max(1, Math.round((Date.now() - rideStartedAt) / 60000)) : null;
  const safety = routeData ? Math.round(routeData.safety_score * 100) : null;
  const avgKmh = routeData && mins ? Math.round((routeData.distance_km / mins) * 60) : null;

  const rate = (n: number) => {
    setStars(n);
    push('Thanks for rating!', 'success');
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <EmberTopbar title="Ride complete" sub={groupId ? groupId.slice(0, 8).toUpperCase() : ''} />
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.scoreBanner}>
          <Text style={styles.scoreNum}>{safety ?? '—'}</Text>
          <View style={styles.scoreText}>
            <Text style={styles.scoreTitle}>Safety score</Text>
            <Text style={styles.scoreSub}>
              {routeData
                ? `${routeData.distance_km.toFixed(1)} km tracked · ${mins ?? '—'} min on the road`
                : 'No route data for this ride.'}
            </Text>
          </View>
        </View>

        <View style={styles.statRow}>
          <View style={styles.stat}>
            <Text style={styles.statValue}>{routeData ? formatKm(routeData.distance_km, units) : '—'}</Text>
            <Text style={styles.statLabel}>DISTANCE</Text>
          </View>
          <View style={styles.stat}>
            <Text style={styles.statValue}>{mins ?? '—'}<Text style={styles.unit}> min</Text></Text>
            <Text style={styles.statLabel}>DURATION</Text>
          </View>
          <View style={styles.stat}>
            <Text style={styles.statValue}>{avgKmh != null ? formatSpeedKmh(avgKmh, units) : '—'}</Text>
            <Text style={styles.statLabel}>AVG SPEED</Text>
          </View>
        </View>

        <Text style={styles.klabel}>RATE THE ROUTE</Text>
        <View style={styles.stars}>
          {[1, 2, 3, 4, 5].map((n) => (
            <Text
              key={n}
              style={[styles.star, n <= stars && styles.starOn]}
              onPress={() => rate(n)}
              accessibilityLabel={`Rate ${n} stars`}
              accessibilityRole="button"
            >
              ★
            </Text>
          ))}
        </View>

        <View style={styles.cta}>
          <EmberButton title="Back to home" onPress={() => navigation.navigate('Home')} accessibilityLabel="Back to home" />
        </View>
        <EmberButton
          title="View in history"
          variant="quiet"
          onPress={() => navigation.navigate('History')}
          accessibilityLabel="View in history"
        />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: EmberColors.bg1 },
  content: { paddingHorizontal: 20, paddingBottom: 30 },
  scoreBanner: {
    flexDirection: 'row', gap: 12, alignItems: 'center',
    backgroundColor: 'rgba(255,77,0,0.05)', borderWidth: 1, borderColor: 'rgba(255,77,0,0.45)',
    borderRadius: EmberRadius.xl, padding: 16, marginTop: 12,
  },
  scoreNum: { fontFamily: EmberFonts.display, fontSize: 40, color: EmberColors.go },
  scoreText: { flex: 1 },
  scoreTitle: { fontFamily: EmberFonts.uiSemiBold, fontSize: 14, color: EmberColors.t1 },
  scoreSub: { fontFamily: EmberFonts.ui, fontSize: 12, color: EmberColors.t2, marginTop: 3 },
  statRow: { flexDirection: 'row', gap: 10, marginTop: 12 },
  stat: {
    flex: 1, backgroundColor: EmberColors.bg2, borderWidth: 1, borderColor: EmberColors.hair,
    borderRadius: EmberRadius.lg, padding: 12, alignItems: 'center',
  },
  statValue: { fontFamily: EmberFonts.mono, fontSize: 15, fontWeight: '700', color: EmberColors.t1 },
  unit: { fontSize: 11, color: EmberColors.t3 },
  statLabel: { fontFamily: EmberFonts.mono, fontSize: 10, letterSpacing: 1, color: EmberColors.t3, marginTop: 2 },
  klabel: {
    fontFamily: EmberFonts.mono, fontSize: 10, letterSpacing: 1.8, color: EmberColors.t3,
    textTransform: 'uppercase', marginTop: 18, marginBottom: 10, textAlign: 'center',
  },
  stars: { flexDirection: 'row', gap: 8, justifyContent: 'center' },
  star: { fontSize: 34, color: EmberColors.t3 },
  starOn: { color: EmberColors.ember },
  cta: { marginTop: 20 },
});
