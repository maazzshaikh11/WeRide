/**
 * EndRideSheet — Ember end-ride confirm (prototype sheet-endride).
 * Stats are the REAL route + session clock. Ending is local (unsubscribe
 * + summary) — STUB: no server ride-session endpoint exists to close
 * groups/{id}.active_ride_id, so the group record is untouched.
 */
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useAppStore } from '../../../store/appStore';
import { useRidersStore } from '../../../store/ridersStore';
import { useRouteStore } from '@routing/client/routeStore';
import { EmberColors, EmberFonts, EmberRadius } from '../../../theme/ember';
import EmberButton from '../../../components/ember/EmberButton';
import EmberSheet from '../../../components/ember/EmberSheet';

interface Props {
  visible: boolean;
  groupName: string;
  onClose: () => void;
  onEnded: () => void;
}

export default function EndRideSheet({ visible, groupName, onClose, onEnded }: Props) {
  const route = useRouteStore((s) => s.route);
  const rideStartedAt = useAppStore((s) => s.rideStartedAt);
  const mins = rideStartedAt ? Math.max(1, Math.round((Date.now() - rideStartedAt) / 60000)) : null;

  const end = () => {
    // No server endpoint closes the ride session — end locally.
    useRidersStore.getState().unsubscribe();
    onClose();
    onEnded();
  };

  return (
    <EmberSheet visible={visible} onClose={onClose}>
      <View style={styles.center}>
        <Text style={styles.title}>End this ride?</Text>
        <Text style={styles.sub}>
          Everyone in <Text style={styles.strong}>{groupName}</Text> will see the ride wrap up.
        </Text>
        <View style={styles.statRow}>
          <View style={styles.stat}>
            <Text style={styles.statValue}>{route ? route.distance_km.toFixed(1) : '—'}<Text style={styles.unit}> km</Text></Text>
            <Text style={styles.statLabel}>DISTANCE</Text>
          </View>
          <View style={styles.stat}>
            <Text style={styles.statValue}>{mins ?? '—'}<Text style={styles.unit}> min</Text></Text>
            <Text style={styles.statLabel}>TIME</Text>
          </View>
          <View style={styles.stat}>
            <Text style={[styles.statValue, styles.go]}>{route ? Math.round(route.safety_score * 100) : '—'}</Text>
            <Text style={styles.statLabel}>SAFETY</Text>
          </View>
        </View>
        <EmberButton title="End ride" onPress={end} accessibilityLabel="Confirm end ride" />
        <EmberButton title="Keep riding" variant="quiet" onPress={onClose} accessibilityLabel="Keep riding" />
      </View>
    </EmberSheet>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: 'stretch' },
  title: { fontFamily: EmberFonts.display, fontSize: 22, color: EmberColors.t1, textAlign: 'center' },
  sub: { fontFamily: EmberFonts.ui, fontSize: 13.5, color: EmberColors.t2, textAlign: 'center', marginTop: 8, marginBottom: 4 },
  strong: { color: EmberColors.t1, fontWeight: '700' },
  statRow: { flexDirection: 'row', gap: 10, marginVertical: 14 },
  stat: {
    flex: 1,
    backgroundColor: EmberColors.bg2,
    borderWidth: 1,
    borderColor: EmberColors.hair,
    borderRadius: EmberRadius.lg,
    padding: 12,
    alignItems: 'center',
  },
  statValue: { fontFamily: EmberFonts.mono, fontSize: 17, fontWeight: '700', color: EmberColors.t1 },
  go: { color: EmberColors.go },
  unit: { fontSize: 11, color: EmberColors.t3 },
  statLabel: { fontFamily: EmberFonts.mono, fontSize: 10, letterSpacing: 1, color: EmberColors.t3, marginTop: 2 },
});
