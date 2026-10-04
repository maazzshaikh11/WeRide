/**
 * ProfileScreen — Ember rider card (prototype v-profile).
 * Identity from the REAL Firebase user; stats from REAL sources
 * (myGroups count, device-local contacts, live riders); contacts CRUD
 * on the real emergencyContactsStore. No placeholder riders or stats.
 */
import React, { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { firebaseAuth } from '../../services/firebaseService';
import { GroupService } from '@routing/group/groupService';
import { useRidersStore } from '../../store/ridersStore';
import { useEmergencyContactsStore } from '../../store/emergencyContactsStore';
import { EmberColors, EmberFonts, EmberRadius } from '../../theme/ember';
import EmberBadge from '../../components/ember/EmberBadge';
import EmberButton from '../../components/ember/EmberButton';
import EmberCard from '../../components/ember/EmberCard';
import { EmberAvatar } from '../../components/ember/EmberAvatar';
import ContactSheet from './sheets/ContactSheet';

export default function ProfileScreen({ navigation }: any) {
  const user = firebaseAuth.currentUser;
  const riders = useRidersStore((s) => s.riders);
  const contacts = useEmergencyContactsStore((s) => s.contacts);
  const removeContact = useEmergencyContactsStore((s) => s.removeContact);
  const [groupCount, setGroupCount] = useState(0);
  const [contactOpen, setContactOpen] = useState(false);

  useEffect(() => {
    if (!user) return;
    const unsub = new GroupService().myGroups((groups) => setGroupCount(groups.length));
    return unsub;
  }, [user]);

  const displayName = user?.displayName ?? user?.email?.split('@')[0] ?? 'Rider';

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.topbar}>
        <View>
          <Text style={styles.title}>Profile</Text>
          <Text style={styles.sub}>RIDER CARD</Text>
        </View>
        <Text
          style={styles.gear}
          onPress={() => navigation?.navigate?.('Settings')}
          accessibilityLabel="Open settings"
          accessibilityRole="button"
        >
          ⚙
        </Text>
      </View>
      <ScrollView contentContainerStyle={styles.content}>
        <EmberCard style={styles.idCard}>
          <EmberAvatar label={displayName} size={64} />
          <View style={styles.idText}>
            <Text style={styles.idName} numberOfLines={1}>{displayName}</Text>
            <Text style={styles.idMeta} numberOfLines={1}>{user?.email ?? user?.uid.slice(0, 8) ?? ''}</Text>
            <EmberBadge label="✓ Verified rider" variant="go" />
          </View>
        </EmberCard>

        <View style={styles.statRow}>
          <View style={styles.stat}>
            <Text style={styles.statValue}>{groupCount}</Text>
            <Text style={styles.statLabel}>GROUPS</Text>
          </View>
          <View style={styles.stat}>
            <Text style={styles.statValue}>{contacts.length}</Text>
            <Text style={styles.statLabel}>CONTACTS</Text>
          </View>
          <View style={styles.stat}>
            <Text style={styles.statValue}>{riders.size}</Text>
            <Text style={styles.statLabel}>RIDERS LIVE</Text>
          </View>
        </View>

        <Text style={styles.klabel}>EMERGENCY CONTACTS</Text>
        <EmberCard style={styles.contacts}>
          {contacts.length === 0 ? (
            <Text style={styles.empty}>No emergency contacts yet — add one below.</Text>
          ) : (
            contacts.map((c, i) => (
              <View key={c.id} style={[styles.mrow, i === contacts.length - 1 && styles.mrowLast]}>
                <EmberAvatar label={c.name} size={40} />
                <View style={styles.mt}>
                  <Text style={styles.mname}>{c.name}</Text>
                  <Text style={styles.msub}>{c.phone}</Text>
                </View>
                <Text
                  style={styles.remove}
                  onPress={() => removeContact(c.id)}
                  accessibilityLabel={`Remove contact ${c.name}`}
                  accessibilityRole="button"
                >
                  Remove
                </Text>
              </View>
            ))
          )}
        </EmberCard>
        <EmberButton title="＋ Add emergency contact" variant="ghost" onPress={() => setContactOpen(true)} accessibilityLabel="Add emergency contact" />
        <Text style={styles.note}>
          On SOS, contacts get your live GPS location and ride direction. You get a 10-second cancel window first.
        </Text>

        <Text style={styles.klabel}>RIDER</Text>
        {[
          { label: 'Family watchers', sub: 'Live link, no app needed', to: 'Family' },
          { label: 'Ride history', sub: 'Active ride + logbook', to: 'History' },
          { label: 'Settings', sub: 'Privacy, units, map style', to: 'Settings' },
        ].map((r) => (
          <Pressable
            key={r.to}
            onPress={() => navigation?.navigate?.(r.to)}
            accessibilityLabel={`Open ${r.label}`}
            accessibilityRole="button"
            style={styles.navRow}
          >
            <View>
              <Text style={styles.navTitle}>{r.label}</Text>
              <Text style={styles.navSub}>{r.sub}</Text>
            </View>
            <Text style={styles.chev}>›</Text>
          </Pressable>
        ))}
      </ScrollView>
      <ContactSheet visible={contactOpen} onClose={() => setContactOpen(false)} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: EmberColors.bg1 },
  topbar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingTop: 12, paddingBottom: 10 },
  title: { fontFamily: EmberFonts.display, fontSize: 24, color: EmberColors.t1 },
  sub: { fontFamily: EmberFonts.mono, fontSize: 10, letterSpacing: 1.8, color: EmberColors.t3, marginTop: 2 },
  gear: { fontSize: 22, color: EmberColors.t2, padding: 8 },
  content: { paddingHorizontal: 20, paddingBottom: 30 },
  idCard: { flexDirection: 'row', gap: 14, alignItems: 'center' },
  idText: { flex: 1, gap: 4, alignItems: 'flex-start' },
  idName: { fontFamily: EmberFonts.display, fontSize: 18, color: EmberColors.t1 },
  idMeta: { fontFamily: EmberFonts.mono, fontSize: 12, color: EmberColors.t3 },
  statRow: { flexDirection: 'row', gap: 10, marginTop: 12 },
  stat: {
    flex: 1, backgroundColor: EmberColors.bg2, borderWidth: 1, borderColor: EmberColors.hair,
    borderRadius: EmberRadius.lg, padding: 12, alignItems: 'center',
  },
  statValue: { fontFamily: EmberFonts.mono, fontSize: 17, fontWeight: '700', color: EmberColors.t1 },
  statLabel: { fontFamily: EmberFonts.mono, fontSize: 10, letterSpacing: 1, color: EmberColors.t3, marginTop: 2 },
  klabel: {
    fontFamily: EmberFonts.mono, fontSize: 10, letterSpacing: 1.8, color: EmberColors.t3,
    textTransform: 'uppercase', marginTop: 18, marginBottom: 10,
  },
  contacts: { paddingHorizontal: 16, paddingVertical: 6, marginBottom: 10 },
  mrow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: EmberColors.hair },
  mrowLast: { borderBottomWidth: 0 },
  mt: { flex: 1 },
  mname: { fontFamily: EmberFonts.uiSemiBold, fontSize: 14.5, color: EmberColors.t1 },
  msub: { fontFamily: EmberFonts.mono, fontSize: 12, color: EmberColors.t3, marginTop: 2 },
  remove: { fontFamily: EmberFonts.ui, fontSize: 12.5, color: EmberColors.t3, padding: 8 },
  note: { fontFamily: EmberFonts.ui, fontSize: 12, lineHeight: 20, color: EmberColors.t3, marginTop: 10 },
  empty: { fontFamily: EmberFonts.ui, fontSize: 13, color: EmberColors.t3, paddingVertical: 8 },
  navRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingVertical: 15, borderBottomWidth: 1, borderBottomColor: EmberColors.hair,
  },
  navTitle: { fontFamily: EmberFonts.uiSemiBold, fontSize: 14.5, color: EmberColors.t1 },
  navSub: { fontFamily: EmberFonts.ui, fontSize: 12, color: EmberColors.t3, marginTop: 2 },
  chev: { fontSize: 22, color: EmberColors.t3 },
});
