/**
 * SettingsScreen — Ember settings (prototype v-settings).
 * Safety toggles write the real settingsStore (hazardAlerts gates the
 * Alerts subscription; crashDetection gates the Live crash banner; units
 * reformat every distance/speed). Sign out clears Firebase identity +
 * local session and returns to Auth. Privacy/Map/About rows are display-
 * only (no dead buttons — they have no onPress).
 */
import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { firebaseAuth } from '../../services/firebaseService';
import { useAppStore } from '../../store/appStore';
import { useRidersStore } from '../../store/ridersStore';
import { useSettingsStore } from '../../store/settingsStore';
import { useToastStore } from '../../store/toastStore';
import { EmberColors, EmberFonts } from '../../theme/ember';
import EmberButton from '../../components/ember/EmberButton';
import EmberTopbar from '../../components/ember/EmberTopbar';
import UnitSheet from './sheets/UnitSheet';

function Toggle({ on, onPress, label }: { on: boolean; onPress: () => void; label: string }) {
  return (
    <Text
      style={[styles.switch, on && styles.switchOn]}
      onPress={onPress}
      accessibilityLabel={label}
      accessibilityRole="switch"
      accessibilityState={{ checked: on }}
    >
      <Text style={styles.knobText}>{on ? '●' : '○'}</Text>
    </Text>
  );
}

export default function SettingsScreen({ navigation }: any) {
  const shareLocation = useSettingsStore((s) => s.shareLocation);
  const setShareLocation = useSettingsStore((s) => s.setShareLocation);
  const hazardAlerts = useSettingsStore((s) => s.hazardAlerts);
  const setHazardAlerts = useSettingsStore((s) => s.setHazardAlerts);
  const crashDetection = useSettingsStore((s) => s.crashDetection);
  const setCrashDetection = useSettingsStore((s) => s.setCrashDetection);
  const units = useSettingsStore((s) => s.units);
  const setGroupId = useAppStore((s) => s.setGroupId);
  const setUserId = useAppStore((s) => s.setUserId);
  const push = useToastStore((s) => s.push);
  const [unitOpen, setUnitOpen] = useState(false);

  const signOut = async () => {
    try {
      await firebaseAuth.signOut();
    } catch {
      // Identity is still cleared locally below.
    }
    useRidersStore.getState().unsubscribe();
    setGroupId(null);
    setUserId(null);
    push('Signed out', 'success');
    navigation.replace('Auth');
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <EmberTopbar title="Settings" sub="MAKE IT YOURS" onBack={() => navigation?.goBack?.()} />
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.klabel}>SAFETY</Text>
        <View style={styles.row}>
          <View style={styles.textWrap}>
            <Text style={styles.rowTitle}>Share live location</Text>
            <Text style={styles.rowSub}>With your active group, during rides</Text>
          </View>
          <Toggle on={shareLocation} onPress={() => setShareLocation(!shareLocation)} label="Toggle share live location" />
        </View>
        <View style={styles.row}>
          <View style={styles.textWrap}>
            <Text style={styles.rowTitle}>Hazard alerts</Text>
            <Text style={styles.rowSub}>Push when a rider reports ahead of you</Text>
          </View>
          <Toggle on={hazardAlerts} onPress={() => setHazardAlerts(!hazardAlerts)} label="Toggle hazard alerts" />
        </View>
        <View style={styles.row}>
          <View style={styles.textWrap}>
            <Text style={styles.rowTitle}>Crash detection</Text>
            <Text style={styles.rowSub}>Auto-start SOS on hard impacts</Text>
          </View>
          <Toggle on={crashDetection} onPress={() => setCrashDetection(!crashDetection)} label="Toggle crash detection" />
        </View>

        <Text style={styles.klabel}>PREFERENCES</Text>
        <View style={styles.row}>
          <View style={styles.textWrap}>
            <Text style={styles.rowTitle}>Units</Text>
            <Text style={styles.rowSub}>{units === 'km' ? 'Kilometres' : 'Miles'}</Text>
          </View>
          <Text style={styles.chev} onPress={() => setUnitOpen(true)} accessibilityLabel="Change units" accessibilityRole="button">›</Text>
        </View>
        <View style={styles.row}>
          <View style={styles.textWrap}>
            <Text style={styles.rowTitle}>Map style</Text>
            <Text style={styles.rowSub}>Ember dark</Text>
          </View>
        </View>
        <View style={styles.row}>
          <View style={styles.textWrap}>
            <Text style={styles.rowTitle}>Privacy</Text>
            <Text style={styles.rowSub}>Location history, data controls</Text>
          </View>
        </View>

        <Text style={styles.klabel}>ABOUT</Text>
        <View style={styles.row}>
          <View style={styles.textWrap}>
            <Text style={styles.rowTitle}>WeRide · Ember</Text>
            <Text style={styles.rowSub}>Group riding, safer together</Text>
          </View>
        </View>

        <EmberButton title="Sign out" variant="quiet" onPress={signOut} accessibilityLabel="Sign out" />
      </ScrollView>
      <UnitSheet visible={unitOpen} onClose={() => setUnitOpen(false)} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: EmberColors.bg1 },
  content: { paddingHorizontal: 20, paddingBottom: 30 },
  klabel: {
    fontFamily: EmberFonts.mono, fontSize: 10, letterSpacing: 1.8, color: EmberColors.t3,
    textTransform: 'uppercase', marginTop: 18, marginBottom: 4,
  },
  row: {
    flexDirection: 'row', alignItems: 'center', gap: 14,
    paddingVertical: 15, borderBottomWidth: 1, borderBottomColor: EmberColors.hair,
  },
  textWrap: { flex: 1 },
  rowTitle: { fontFamily: EmberFonts.uiSemiBold, fontSize: 14.5, color: EmberColors.t1 },
  rowSub: { fontFamily: EmberFonts.ui, fontSize: 12, color: EmberColors.t3, marginTop: 2 },
  chev: { fontSize: 22, color: EmberColors.t3, padding: 8 },
  switch: {
    width: 50, height: 30, borderRadius: 15, backgroundColor: EmberColors.bg3,
    borderWidth: 1, borderColor: EmberColors.hair2, textAlign: 'center', lineHeight: 28,
    overflow: 'hidden',
  },
  switchOn: { backgroundColor: EmberColors.ember },
  knobText: { fontSize: 14, color: EmberColors.t1 },
});
