/**
 * HomeScreen — Ember My Rides dashboard (prototype v-home).
 * Greeting + date + group count (real), join-code row (real
 * GroupService.joinGroup), LIVE banner for the group with an active ride
 * (real active_ride_id), Up next / Your rides from myGroups (real), Past
 * as an honest empty state (no ride-history backend exists).
 * Bell opens Alerts; the dot comes from fresh hazard clusters on the live
 * group (real subscribeToHazardClusters via useAlertDotStore).
 */
import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { firebaseAuth } from '../../services/firebaseService';
import { useAppStore } from '../../store/appStore';
import { useToastStore } from '../../store/toastStore';
import { useAlertDotStore } from '../../store/alertDotStore';
import { EmberColors, EmberFonts, EmberRadius } from '../../theme/ember';
import EmberBadge from '../../components/ember/EmberBadge';
import EmberCard from '../../components/ember/EmberCard';
import EmberFab from '../../components/ember/EmberFab';
import EmberButton from '../../components/ember/EmberButton';
import { EmberIconButton } from '../../components/ember/EmberTopbar';
import { EmberAvatarStack } from '../../components/ember/EmberAvatar';
import CreateGroupSheet from './sheets/CreateGroupSheet';
import { GroupService, Group } from '@routing/group/groupService';
import { subscribeToHazardClusters } from '@hazard/services/hazardService';

function greeting(): string {
  const hr = new Date().getHours();
  if (hr < 5) return 'Good night';
  if (hr < 12) return 'Good morning';
  if (hr < 17) return 'Good afternoon';
  if (hr < 21) return 'Good evening';
  return 'Good night';
}

function dateLine(count: number): string {
  const d = new Date()
    .toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
    .toUpperCase()
    .replace(/,/g, '');
  return `${d} · ${count} GROUP${count === 1 ? '' : 'S'}`;
}

function userInitials(): string {
  const u = firebaseAuth.currentUser;
  const base = u?.displayName ?? u?.email ?? 'Rider';
  return base.replace(/[^a-zA-Z]/g, '').slice(0, 2).toUpperCase() || 'YO';
}

export default function HomeScreen({ navigation }: any) {
  const [groups, setGroups] = useState<Group[]>([]);
  const [loading, setLoading] = useState(true);
  const [joinCode, setJoinCode] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const setGroupId = useAppStore((s) => s.setGroupId);
  const push = useToastStore((s) => s.push);
  const hasNew = useAlertDotStore((s) => s.hasNew);
  const report = useAlertDotStore((s) => s.report);
  const uid = firebaseAuth.currentUser?.uid;

  useEffect(() => {
    if (!uid) {
      setLoading(false);
      return;
    }
    const svc = new GroupService();
    const unsub = svc.myGroups((fetched) => {
      setGroups(fetched);
      setLoading(false);
    });
    return unsub;
  }, [uid]);

  const liveGroup = useMemo(() => groups.find((g) => g.active_ride_id), [groups]);
  const upcoming = useMemo(() => groups.filter((g) => !g.active_ride_id), [groups]);

  // Dot the bell when fresh hazard clusters land on the live group.
  useEffect(() => {
    if (!liveGroup) return;
    const unsub = subscribeToHazardClusters(liveGroup.id, (clusters) => {
      report(clusters.map((c) => c.cluster_id));
    });
    return unsub;
  }, [liveGroup, report]);

  const openGroup = (id: string) => {
    setGroupId(id);
    navigation.navigate('GroupDetail', { groupId: id });
  };

  const join = async () => {
    const code = joinCode.trim();
    if (!code) {
      push('Enter an invite code first', 'warn');
      return;
    }
    try {
      await new GroupService().joinGroup(code);
      setJoinCode('');
      push('Joined group', 'success');
      openGroup(code);
    } catch (e: any) {
      push(e?.message ?? 'Failed to join group', 'error');
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.topbar}>
        <Text
          style={styles.avatar}
          onPress={() => navigation.navigate('Profile')}
          accessibilityLabel="Open profile"
          accessibilityRole="button"
        >
          {userInitials()}
        </Text>
        <View style={styles.titleWrap}>
          <Text style={styles.title}>
            {greeting()}, rider
          </Text>
          <Text style={styles.sub}>{dateLine(groups.length)}</Text>
        </View>
        <EmberIconButton glyph="🔔" label="Open alerts" dot={hasNew} onPress={() => navigation.navigate('Alerts')} />
      </View>

      <View style={styles.joinRow}>
        <TextInput
          style={styles.field}
          placeholder="Join code"
          placeholderTextColor={EmberColors.t3}
          value={joinCode}
          onChangeText={setJoinCode}
          autoCapitalize="none"
          accessibilityLabel="Join code input"
        />
        <EmberButton title="Join" variant="ghost" onPress={join} accessibilityLabel="Join group" />
      </View>

      <ScrollView contentContainerStyle={styles.list} style={styles.scroll}>
        {liveGroup ? (
          <EmberCard style={styles.liveBanner}>
            <View style={styles.liveRow}>
              <View style={styles.liveIcon}>
                <Text style={styles.liveGlyph}>⚡</Text>
              </View>
              <View style={styles.liveText}>
                <EmberBadge label="Live now" variant="ember" />
                <Text style={styles.liveName} numberOfLines={1}>{liveGroup.name}</Text>
                <Text style={styles.liveMeta}>
                  {liveGroup.member_ids.length} rider{liveGroup.member_ids.length === 1 ? '' : 's'} on the road · tap to jump in
                </Text>
              </View>
              <Text
                style={styles.chev}
                onPress={() => {
                  setGroupId(liveGroup.id);
                  navigation.navigate('Live', { groupId: liveGroup.id });
                }}
                accessibilityLabel={`Jump into live ride ${liveGroup.name}`}
                accessibilityRole="button"
              >
                ›
              </Text>
            </View>
          </EmberCard>
        ) : null}

        <Text style={styles.eyebrow}>UP NEXT</Text>
        {loading ? (
          <ActivityIndicator color={EmberColors.ember} style={styles.loader} />
        ) : upcoming.length === 0 ? (
          <Text style={styles.empty}>No upcoming rides — create one with ＋ below.</Text>
        ) : (
          upcoming.map((g) => (
            <EmberCard key={g.id} style={styles.rideCard}>
              <Text
                style={styles.rideBody}
                onPress={() => openGroup(g.id)}
                accessibilityLabel={`Open ride ${g.name}`}
                accessibilityRole="button"
              >
                <Text style={styles.rideName}>{g.name}{'\n'}</Text>
                <Text style={styles.rideMeta}>
                  {g.member_ids.length} rider{g.member_ids.length === 1 ? '' : 's'} · tap to open
                </Text>
              </Text>
              <View style={styles.rideFoot}>
                <EmberAvatarStack names={g.member_ids} max={4} />
                <Text style={styles.viewLink}>VIEW ›</Text>
              </View>
            </EmberCard>
          ))
        )}

        <Text style={styles.eyebrow}>PAST</Text>
        <Text style={styles.empty}>Completed rides will appear here once ride history lands in the backend.</Text>
      </ScrollView>

      <View style={styles.fabWrap} pointerEvents="box-none">
        <EmberFab onPress={() => setCreateOpen(true)} accessibilityLabel="Create group">
          <Text style={styles.fabGlyph}>＋</Text>
        </EmberFab>
      </View>

      <CreateGroupSheet
        visible={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={(id) => {
          setCreateOpen(false);
          openGroup(id);
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: EmberColors.bg1 },
  topbar: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, paddingTop: 12, paddingBottom: 10 },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: EmberColors.ember,
    color: '#0B0500',
    fontFamily: EmberFonts.display,
    fontSize: 15,
    fontWeight: '700',
    textAlign: 'center',
    lineHeight: 40,
    overflow: 'hidden',
  },
  titleWrap: { flex: 1 },
  title: { fontFamily: EmberFonts.display, fontSize: 24, color: EmberColors.t1 },
  sub: { fontFamily: EmberFonts.mono, fontSize: 10, letterSpacing: 1.8, color: EmberColors.t3, marginTop: 2 },
  joinRow: { flexDirection: 'row', gap: 10, paddingHorizontal: 20, paddingBottom: 14, alignItems: 'center' },
  field: {
    flex: 1,
    backgroundColor: EmberColors.bg2,
    borderWidth: 1,
    borderColor: EmberColors.hair2,
    borderRadius: EmberRadius.md,
    paddingVertical: 13,
    paddingHorizontal: 16,
    fontFamily: EmberFonts.ui,
    fontSize: 15,
    color: EmberColors.t1,
  },
  scroll: { flex: 1 },
  list: { paddingBottom: 120 },
  liveBanner: {
    marginHorizontal: 20,
    marginBottom: 14,
    borderColor: 'rgba(255,77,0,0.45)',
    backgroundColor: EmberColors.bg2,
  },
  liveRow: { flexDirection: 'row', gap: 14, alignItems: 'center' },
  liveIcon: {
    width: 52,
    height: 52,
    borderRadius: 16,
    backgroundColor: EmberColors.ember,
    justifyContent: 'center',
    alignItems: 'center',
  },
  liveGlyph: { fontSize: 24, color: '#0B0500' },
  liveText: { flex: 1, gap: 6, alignItems: 'flex-start' },
  liveName: { fontFamily: EmberFonts.display, fontSize: 18, color: EmberColors.t1 },
  liveMeta: { fontFamily: EmberFonts.ui, fontSize: 12.5, color: EmberColors.t2 },
  chev: { fontSize: 28, color: EmberColors.ember },
  eyebrow: {
    fontFamily: EmberFonts.mono,
    fontSize: 10,
    letterSpacing: 2,
    color: EmberColors.ember,
    paddingHorizontal: 20,
    paddingTop: 14,
    paddingBottom: 10,
  },
  loader: { marginTop: 12 },
  empty: { fontFamily: EmberFonts.ui, fontSize: 13, color: EmberColors.t3, paddingHorizontal: 20, lineHeight: 20 },
  rideCard: { marginHorizontal: 20, marginBottom: 14, padding: 0, overflow: 'hidden' },
  rideBody: { paddingHorizontal: 16, paddingTop: 15 },
  rideName: { fontFamily: EmberFonts.display, fontSize: 19, color: EmberColors.t1 },
  rideMeta: { fontFamily: EmberFonts.ui, fontSize: 12.5, color: EmberColors.t2 },
  rideFoot: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 12,
    paddingHorizontal: 16,
    paddingBottom: 16,
  },
  viewLink: { fontFamily: EmberFonts.mono, fontSize: 10, letterSpacing: 1.5, color: EmberColors.ember },
  fabWrap: { position: 'absolute', right: 20, bottom: 100 },
  fabGlyph: { fontSize: 28, color: '#0B0500', lineHeight: 30 },
});
