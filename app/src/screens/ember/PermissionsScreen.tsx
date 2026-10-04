/**
 * PermissionsScreen — Ember permissions primer (prototype v-perm).
 * Each row performs its REAL OS request:
 *  - Location: requestLocationPermission() (Person A, @tracking/permissions)
 *  - Notifications: firebaseMessaging.requestPermission() (FCM)
 *  - Motion & fitness: no explicit OS API is wired; Allow records the
 *    preference and the real iOS motion prompt appears when the
 *    SensorStream starts at ride start (NSMotionUsageDescription is set).
 * Enable & continue / Not now both enter Home — tracking starts lazily.
 */
import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { requestLocationPermission } from '@tracking/permissions';
import { firebaseMessaging } from '../../services/firebaseService';
import { useToastStore } from '../../store/toastStore';
import { EmberColors, EmberFonts, EmberRadius } from '../../theme/ember';
import EmberButton from '../../components/ember/EmberButton';

const ROWS = [
  { id: 'location', glyph: '◎', title: 'Location — Always', body: 'Shares your verified position with your active group, 1×/sec.' },
  { id: 'notify', glyph: '🔔', title: 'Notifications', body: 'Hazard alerts, SOS pings and ride invites from your crew.' },
  { id: 'motion', glyph: '⚡', title: 'Motion & fitness', body: 'Detects hard braking and possible crashes for auto SOS.' },
] as const;

type RowId = (typeof ROWS)[number]['id'];

export default function PermissionsScreen({ navigation }: any) {
  const [granted, setGranted] = useState<Record<RowId, boolean>>({ location: false, notify: false, motion: false });
  const push = useToastStore((s) => s.push);

  const allow = async (id: RowId) => {
    if (id === 'location') {
      const ok = await requestLocationPermission();
      setGranted((g) => ({ ...g, location: ok }));
      if (!ok) push('Location denied — the crew will not see you live', 'warn');
      return;
    }
    if (id === 'notify') {
      try {
        const status = await firebaseMessaging.requestPermission();
        const ok = status === 1;
        setGranted((g) => ({ ...g, notify: ok }));
        if (!ok) push('Notifications denied — hazard and SOS pings will be silent', 'warn');
      } catch {
        push('Could not request notification permission', 'warn');
      }
      return;
    }
    // Motion: no standalone request API; preference recorded, OS prompt fires at tracking start.
    setGranted((g) => ({ ...g, motion: true }));
  };

  const enter = () => navigation.replace('MainTabs');

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.title}>{'WeRide needs\na few things.'}</Text>
        <Text style={styles.sub}>
          Live tracking only works if the app can see where you are — even in the background, so the crew never loses you.
        </Text>
        {ROWS.map((row) => (
          <View key={row.id} style={styles.row}>
            <View style={styles.icon}>
              <Text style={styles.glyph}>{row.glyph}</Text>
            </View>
            <View style={styles.textWrap}>
              <Text style={styles.rowTitle}>{row.title}</Text>
              <Text style={styles.rowBody}>{row.body}</Text>
            </View>
            <Text
              style={[styles.chip, granted[row.id] && styles.chipOn]}
              onPress={() => allow(row.id)}
              accessibilityLabel={`Allow ${row.title}`}
              accessibilityRole="button"
            >
              {granted[row.id] ? 'Allowed' : 'Allow'}
            </Text>
          </View>
        ))}
      </ScrollView>
      <View style={styles.foot}>
        <EmberButton title="Enable & continue" onPress={enter} accessibilityLabel="Enable and continue" />
        <EmberButton title="Not now" variant="quiet" onPress={enter} accessibilityLabel="Skip permissions" />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: EmberColors.bg1 },
  content: { paddingHorizontal: 20, paddingTop: 30 },
  title: { fontFamily: EmberFonts.display, fontSize: 30, fontWeight: '700', lineHeight: 35, color: EmberColors.t1 },
  sub: { fontFamily: EmberFonts.ui, fontSize: 13.5, lineHeight: 22, color: EmberColors.t3, marginTop: 10, marginBottom: 22 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    backgroundColor: EmberColors.bg2,
    borderWidth: 1,
    borderColor: EmberColors.hair,
    borderRadius: EmberRadius.xl,
    padding: 16,
    marginBottom: 12,
  },
  icon: {
    width: 46,
    height: 46,
    borderRadius: 14,
    backgroundColor: EmberColors.emberSoft,
    justifyContent: 'center',
    alignItems: 'center',
  },
  glyph: { fontSize: 22, color: EmberColors.ember },
  textWrap: { flex: 1 },
  rowTitle: { fontFamily: EmberFonts.uiSemiBold, fontSize: 14.5, fontWeight: '600', color: EmberColors.t1 },
  rowBody: { fontFamily: EmberFonts.ui, fontSize: 12, lineHeight: 18, color: EmberColors.t3, marginTop: 3 },
  chip: {
    fontFamily: EmberFonts.uiSemiBold,
    fontSize: 12.5,
    fontWeight: '600',
    color: EmberColors.t2,
    backgroundColor: EmberColors.bg2,
    borderWidth: 1,
    borderColor: EmberColors.hair2,
    borderRadius: EmberRadius.pill,
    paddingVertical: 8,
    paddingHorizontal: 14,
    overflow: 'hidden',
  },
  chipOn: { backgroundColor: EmberColors.emberSoft, borderColor: EmberColors.ember, color: EmberColors.ember },
  foot: { paddingHorizontal: 20, paddingBottom: 40, paddingTop: 14 },
});
