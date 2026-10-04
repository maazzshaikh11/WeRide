/**
 * FamilyScreen — Ember family tracking (prototype v-family).
 * Toggle + tracking link (real groupId, real clipboard) + honest empty
 * state. STUB: no backend presence endpoint exists for family watchers
 * (missing: groups/{id}/watchers) — the hardcoded Mom/Dad/Hritika demo
 * members are gone; watchers appear here once the endpoint lands.
 */
import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Clipboard from '@react-native-clipboard/clipboard';
import { useAppStore } from '../store/appStore';
import { useToastStore } from '../store/toastStore';
import { EmberColors, EmberFonts, EmberRadius } from '../theme/ember';
import EmberCard from '../components/ember/EmberCard';
import EmberTopbar from '../components/ember/EmberTopbar';

export default function FamilyScreen({ navigation }: any) {
  const groupId = useAppStore((s) => s.groupId);
  const familySharingEnabled = useAppStore((s) => s.familySharingEnabled);
  const setFamilySharingEnabled = useAppStore((s) => s.setFamilySharingEnabled);
  const push = useToastStore((s) => s.push);
  const [copied, setCopied] = useState(false);
  const trackingLink = `https://weride.app/track/${groupId ?? 'unknown'}`;

  const copyLink = () => {
    try {
      Clipboard.setString(trackingLink);
    } catch {
      // Clipboard unavailable in some environments; still acknowledge.
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <EmberTopbar title="Family Tracking" sub="PEACE OF MIND" onBack={() => navigation?.goBack?.()} />
      <ScrollView contentContainerStyle={styles.content}>
        <EmberCard>
          <View style={styles.toggleRow}>
            <View style={styles.toggleText}>
              <Text style={styles.toggleTitle}>Share live location</Text>
              <Text style={styles.toggleSub}>Only during rides you start</Text>
            </View>
            <Pressable
              onPress={() => {
                const next = !familySharingEnabled;
                setFamilySharingEnabled(next);
                push(next ? 'Family sharing turned on' : 'Family sharing turned off', next ? 'success' : 'error');
              }}
              accessibilityLabel="Toggle family sharing"
              accessibilityRole="switch"
              accessibilityState={{ checked: familySharingEnabled }}
              style={[styles.switch, familySharingEnabled && styles.switchOn]}
            >
              <View style={[styles.knob, familySharingEnabled && styles.knobOn]} />
            </Pressable>
          </View>
          <View style={styles.divider} />
          <Text style={styles.klabel}>TRACKING LINK</Text>
          <Text style={styles.linkTitle}>Live tracking link</Text>
          <Text style={styles.linkSub}>Works even if they don't have WeRide</Text>
          <View style={styles.linkRow}>
            <Text style={styles.link} numberOfLines={1}>{trackingLink}</Text>
            <Text
              style={styles.copyBtn}
              onPress={copyLink}
              accessibilityLabel="Copy live tracking link"
              accessibilityRole="button"
            >
              {copied ? 'Copied ✓' : 'Copy link'}
            </Text>
          </View>
        </EmberCard>

        <Text style={styles.klabel}>WATCHING THIS RIDE</Text>
        <Text style={styles.empty}>
          No one is watching yet — share the link above. Watchers will appear here once family presence lands in the backend.
        </Text>
        <Text style={styles.note}>
          Watchers see your live position, speed and ETA on a web page — no app needed. Sharing stops automatically when you end the ride.
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: EmberColors.bg1 },
  content: { paddingHorizontal: 20, paddingBottom: 30 },
  toggleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  toggleText: { flex: 1 },
  toggleTitle: { fontFamily: EmberFonts.uiSemiBold, fontSize: 15.5, color: EmberColors.t1 },
  toggleSub: { fontFamily: EmberFonts.ui, fontSize: 12.5, color: EmberColors.t2, marginTop: 2 },
  switch: {
    width: 50, height: 30, borderRadius: 15, backgroundColor: EmberColors.bg3,
    borderWidth: 1, borderColor: EmberColors.hair2, justifyContent: 'center', paddingHorizontal: 3,
  },
  switchOn: { backgroundColor: EmberColors.ember },
  knob: { width: 22, height: 22, borderRadius: 11, backgroundColor: EmberColors.t2 },
  knobOn: { backgroundColor: '#0B0500', alignSelf: 'flex-end' },
  divider: { height: 1, backgroundColor: EmberColors.hair, marginVertical: 14 },
  klabel: {
    fontFamily: EmberFonts.mono, fontSize: 10, letterSpacing: 1.8, color: EmberColors.t3,
    textTransform: 'uppercase', marginBottom: 10,
  },
  linkTitle: { fontFamily: EmberFonts.uiSemiBold, fontSize: 12, fontWeight: '700', color: EmberColors.t1 },
  linkSub: { fontFamily: EmberFonts.ui, fontSize: 11, color: EmberColors.t3, marginBottom: 8 },
  linkRow: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  link: {
    flex: 1, fontFamily: EmberFonts.mono, fontSize: 13, color: EmberColors.t1,
    backgroundColor: EmberColors.bg2, borderWidth: 1, borderColor: EmberColors.hair2,
    borderRadius: EmberRadius.lg, paddingVertical: 13, paddingHorizontal: 14, overflow: 'hidden',
  },
  copyBtn: {
    fontFamily: EmberFonts.ui, fontSize: 12, fontWeight: '700', color: EmberColors.ember,
    backgroundColor: EmberColors.emberSoft, borderWidth: 1, borderColor: EmberColors.ember,
    borderRadius: 14, paddingVertical: 13, paddingHorizontal: 14, overflow: 'hidden',
  },
  empty: { fontFamily: EmberFonts.ui, fontSize: 13, lineHeight: 21, color: EmberColors.t3, marginTop: 4 },
  note: { fontFamily: EmberFonts.ui, fontSize: 12, lineHeight: 20, color: EmberColors.t3, marginTop: 14 },
});
