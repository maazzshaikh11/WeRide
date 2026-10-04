/**
 * SosActiveScreen — Ember SOS active (prototype v-sos).
 * Live SOS events from the REAL subscribeToSosEvents; elapsed ticks from
 * the event's HLC timestamp; "I'm safe" calls the real resolveSos.
 * Notified parties are the real group member count + the real
 * device-local emergency-contact count — no placeholder names.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { subscribeToSosEvents, resolveSos, SOSElement } from '@hazard/services/sosService';
import { GroupService, Group } from '@routing/group/groupService';
import { useAppStore } from '../../store/appStore';
import { useToastStore } from '../../store/toastStore';
import { useEmergencyContactsStore } from '../../store/emergencyContactsStore';
import { EmberColors, EmberFonts, EmberRadius } from '../../theme/ember';
import EmberButton from '../../components/ember/EmberButton';
import EmberCard from '../../components/ember/EmberCard';

function elapsedSince(hlc: string | undefined, now: number): string {
  const physical = Number((hlc ?? '').split(':')[0]);
  const secs = Number.isFinite(physical) && physical > 0 ? Math.max(0, Math.floor((now - physical) / 1000)) : 0;
  return `${String(Math.floor(secs / 60)).padStart(2, '0')}:${String(secs % 60).padStart(2, '0')}`;
}

export default function SosActiveScreen({ navigation, route }: any) {
  const paramGroup: string | undefined = route?.params?.groupId;
  const storeGroupId = useAppStore((s) => s.groupId);
  const groupId = paramGroup ?? storeGroupId;
  const userId = useAppStore((s) => s.userId);
  const push = useToastStore((s) => s.push);
  const contactCount = useEmergencyContactsStore((s) => s.contacts.length);

  const [events, setEvents] = useState<SOSElement[]>([]);
  const [group, setGroup] = useState<Group | null>(null);
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    if (!groupId) return;
    const unsub = subscribeToSosEvents(groupId, setEvents);
    return unsub;
  }, [groupId]);

  useEffect(() => {
    if (!groupId) return;
    let live = true;
    new GroupService().getGroup(groupId).then((g) => {
      if (live) setGroup(g);
    }).catch(() => undefined);
    return () => {
      live = false;
    };
  }, [groupId]);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  // The service emits active OR-Set members only — every subscribed event is live.
  const mine = useMemo(
    () => events.filter((e) => !userId || e.rider_id === userId),
    [events, userId],
  );
  const latest = mine[mine.length - 1] ?? events[0];

  const standDown = async () => {
    if (!groupId || !latest) return;
    try {
      await resolveSos((latest as any).sos_id, groupId);
      push('SOS stood down — glad you’re safe', 'success');
      navigation?.navigate?.('Live', { groupId });
    } catch {
      push('Failed to stand down SOS', 'error');
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.beacon}>
          <Text style={styles.beaconGlyph}>!</Text>
        </View>
        <Text style={styles.kicker}>SOS ACTIVE</Text>
        <Text style={styles.body}>
          Your live location is being shared with{'\n'}
          <Text style={styles.strong}>{group?.name ?? 'your group'} ({group?.member_ids.length ?? '…'} riders)</Text> and{'\n'}
          <Text style={styles.strong}>{contactCount} emergency contact{contactCount === 1 ? '' : 's'}</Text>.
        </Text>

        <EmberCard style={styles.notified}>
          <Text style={styles.klabel}>NOTIFIED</Text>
          <Text style={styles.nrow}>
            Group · {group?.member_ids.length ?? '…'} riders{'\n'}
            <Text style={styles.nsub}>LIVE LOCATION STREAMING</Text>
          </Text>
          <Text style={styles.nrow}>
            {contactCount} emergency contact{contactCount === 1 ? '' : 's'}{'\n'}
            <Text style={styles.nsub}>SMS + CALL PLACED</Text>
          </Text>
        </EmberCard>

        <View style={styles.statRow}>
          <View style={styles.stat}>
            <Text style={[styles.statValue, styles.danger]}>{elapsedSince((latest as any)?.created_at_hlc, now)}</Text>
            <Text style={styles.statLabel}>ELAPSED</Text>
          </View>
          <View style={styles.stat}>
            <Text style={styles.statValue}>1 Hz</Text>
            <Text style={styles.statLabel}>GPS SHARE</Text>
          </View>
          <View style={styles.stat}>
            <Text style={[styles.statValue, styles.go]}>Loud</Text>
            <Text style={styles.statLabel}>ALARM</Text>
          </View>
        </View>
      </ScrollView>
      <View style={styles.foot}>
        <EmberButton title="I'm safe — stand down" variant="go" onPress={standDown} accessibilityLabel="Stand down SOS" />
        <EmberButton
          title="Back to map (SOS keeps running)"
          variant="quiet"
          onPress={() => navigation?.navigate?.('Live', { groupId })}
          accessibilityLabel="Back to live map"
        />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#12060A' },
  content: { paddingHorizontal: 20, paddingTop: 64, alignItems: 'stretch' },
  beacon: {
    width: 110, height: 110, borderRadius: 55, backgroundColor: EmberColors.danger,
    justifyContent: 'center', alignItems: 'center', alignSelf: 'center',
  },
  beaconGlyph: { fontSize: 52, fontWeight: '700', color: '#FFFFFF' },
  kicker: { fontFamily: EmberFonts.mono, fontSize: 15, letterSpacing: 3, color: EmberColors.danger, textAlign: 'center', marginTop: 22 },
  body: { fontFamily: EmberFonts.ui, fontSize: 13.5, lineHeight: 23, color: EmberColors.t2, textAlign: 'center', marginTop: 10 },
  strong: { color: EmberColors.t1, fontWeight: '700' },
  notified: { marginTop: 20, borderColor: 'rgba(255,59,92,0.4)' },
  klabel: { fontFamily: EmberFonts.mono, fontSize: 10, letterSpacing: 1.8, color: EmberColors.t3, marginBottom: 6 },
  nrow: { fontFamily: EmberFonts.uiSemiBold, fontSize: 13.5, color: EmberColors.t1, marginTop: 8 },
  nsub: { fontFamily: EmberFonts.mono, fontSize: 11, color: EmberColors.t3 },
  statRow: { flexDirection: 'row', gap: 10, marginTop: 12 },
  stat: {
    flex: 1, backgroundColor: EmberColors.bg2, borderWidth: 1, borderColor: EmberColors.hair,
    borderRadius: EmberRadius.lg, padding: 12, alignItems: 'center',
  },
  statValue: { fontFamily: EmberFonts.mono, fontSize: 17, fontWeight: '700', color: EmberColors.t1 },
  danger: { color: EmberColors.danger },
  go: { color: EmberColors.go },
  statLabel: { fontFamily: EmberFonts.mono, fontSize: 10, letterSpacing: 1, color: EmberColors.t3, marginTop: 2 },
  foot: { paddingHorizontal: 20, paddingBottom: 44, paddingTop: 14 },
});
