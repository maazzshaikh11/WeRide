/**
 * GroupListScreen — Ember Groups tab (prototype v-groups).
 * Create / Join (real GroupService) + Active (real active_ride_id) /
 * Upcoming sections from myGroups. No Past section: no ride-history
 * backend exists (see HistoryScreen empty state).
 */
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { firebaseAuth } from '../services/firebaseService';
import { useAppStore } from '../store/appStore';
import { useToastStore } from '../store/toastStore';
import { EmberColors, EmberFonts } from '../theme/ember';
import EmberButton from '../components/ember/EmberButton';
import EmberCard from '../components/ember/EmberCard';
import EmberFab from '../components/ember/EmberFab';
import { EmberAvatar } from '../components/ember/EmberAvatar';
import CreateGroupSheet from './ember/sheets/CreateGroupSheet';
import JoinSheet from './ember/sheets/JoinSheet';
import { GroupService, Group } from '@routing/group/groupService';

function avatarVariant(name: string): 'ember' | 'ice' | 'go' | 'warn' {
  const variants = ['ember', 'ice', 'go', 'warn'] as const;
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) % 997;
  return variants[h % variants.length];
}

export default function GroupListScreen({ navigation }: any) {
  const [groups, setGroups] = useState<Group[]>([]);
  const [loading, setLoading] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [joinOpen, setJoinOpen] = useState(false);
  const uid = firebaseAuth.currentUser?.uid;
  const setGroupId = useAppStore((s) => s.setGroupId);
  const push = useToastStore((s) => s.push);
  const [joinCode, setJoinCode] = useState('');

  useEffect(() => {
    if (!uid) return;
    setLoading(true);
    const unsub = new GroupService().myGroups((fetched) => {
      setGroups(fetched);
      setLoading(false);
    });
    return unsub;
  }, [uid]);

  const openGroup = (id: string) => {
    setGroupId(id);
    navigation.navigate('GroupDetail', { groupId: id });
  };

  const quickJoin = async () => {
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

  const active = groups.filter((g) => g.active_ride_id);
  const upcoming = groups.filter((g) => !g.active_ride_id);

  const row = (g: Group, live: boolean) => (
    <Pressable
      key={g.id}
      onPress={() => openGroup(g.id)}
      accessibilityLabel={`Open ride ${g.name}`}
      accessibilityRole="button"
    >
      <EmberCard style={styles.row}>
        <EmberAvatar label={g.name} variant={avatarVariant(g.name)} size={48} />
        <View style={styles.rowText}>
          <Text style={styles.rowName} numberOfLines={1}>{g.name}</Text>
          <Text style={[styles.rowMeta, live && styles.rowMetaLive]}>
            {live
              ? `● LIVE · ${g.member_ids.length} RIDERS`
              : `${g.member_ids.length} MEMBER${g.member_ids.length === 1 ? '' : 'S'}`}
          </Text>
        </View>
        <Text style={styles.chev}>›</Text>
      </EmberCard>
    </Pressable>
  );

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.topbar}>
        <View>
          <Text style={styles.title}>Groups</Text>
          <Text style={styles.sub}>RIDE WITH YOUR CREW</Text>
        </View>
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.ctaRow}>
          <View style={styles.half}>
            <EmberButton title="＋ Create" onPress={() => setCreateOpen(true)} accessibilityLabel="Create new ride" />
          </View>
          <View style={styles.half}>
            <EmberButton title="Join" variant="ghost" onPress={() => setJoinOpen(true)} accessibilityLabel="Join group" />
          </View>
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
          <EmberButton title="Join" variant="ghost" onPress={quickJoin} accessibilityLabel="Join group with code" />
        </View>

        {loading ? <ActivityIndicator color={EmberColors.ember} /> : null}

        <Text style={styles.klabel}>ACTIVE</Text>
        {active.length === 0 && !loading ? <Text style={styles.empty}>No live rides right now.</Text> : null}
        {active.map((g) => row(g, true))}

        <Text style={styles.klabel}>UPCOMING</Text>
        {upcoming.length === 0 && !loading ? <Text style={styles.empty}>No upcoming groups — create one below.</Text> : null}
        {upcoming.map((g) => row(g, false))}
      </ScrollView>

      <View style={styles.fabWrap} pointerEvents="box-none">
        <EmberFab onPress={() => setCreateOpen(true)} accessibilityLabel="Create new ride">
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
      <JoinSheet
        visible={joinOpen}
        onClose={() => setJoinOpen(false)}
        onJoined={(id) => {
          setJoinOpen(false);
          openGroup(id);
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: EmberColors.bg1 },
  topbar: { paddingHorizontal: 20, paddingTop: 12, paddingBottom: 10 },
  title: { fontFamily: EmberFonts.display, fontSize: 24, color: EmberColors.t1 },
  sub: { fontFamily: EmberFonts.mono, fontSize: 10, letterSpacing: 1.8, color: EmberColors.t3, marginTop: 2 },
  content: { paddingHorizontal: 20, paddingBottom: 120 },
  ctaRow: { flexDirection: 'row', gap: 10, marginBottom: 6 },
  half: { flex: 1 },
  joinRow: { flexDirection: 'row', gap: 10, alignItems: 'center', marginVertical: 10 },
  field: {
    flex: 1,
    backgroundColor: EmberColors.bg2,
    borderWidth: 1,
    borderColor: EmberColors.hair2,
    borderRadius: 12,
    paddingVertical: 13,
    paddingHorizontal: 16,
    fontFamily: EmberFonts.ui,
    fontSize: 15,
    color: EmberColors.t1,
  },
  klabel: {
    fontFamily: EmberFonts.mono,
    fontSize: 10,
    letterSpacing: 1.8,
    color: EmberColors.t3,
    textTransform: 'uppercase',
    marginTop: 18,
    marginBottom: 10,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 10 },
  rowPress: { flexShrink: 0 },
  rowText: { flex: 1 },
  rowName: { fontFamily: EmberFonts.uiSemiBold, fontSize: 15, color: EmberColors.t1 },
  rowMeta: { fontFamily: EmberFonts.mono, fontSize: 11.5, color: EmberColors.t3 },
  rowMetaLive: { color: EmberColors.danger, fontWeight: '700' },
  chev: { fontSize: 22, color: EmberColors.t3 },
  empty: { fontFamily: EmberFonts.ui, fontSize: 13, color: EmberColors.t3, marginBottom: 6 },
  fabWrap: { position: 'absolute', right: 20, bottom: 100 },
  fabGlyph: { fontSize: 28, color: '#0B0500', lineHeight: 30 },
});
