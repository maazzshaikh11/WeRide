/**
 * GroupDetailScreen — Ember group detail (prototype v-gdetail).
 * Name, member count (real getGroup), invite code = the real group document
 * id (copy via Clipboard), live member rows from ridersStore (real speed
 * from VerifiedLocation.speed_mps + marker state), route stats from the
 * real route store (distance/safety), Plan route → Plan, Live → ride-it
 * fork → Live, Invite → sheet. Leave clears the local session.
 * STUB: removing the device from groups/{id}.member_ids server-side has no
 * GroupService endpoint — leave is local-only until one exists.
 */
import React, { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Clipboard from '@react-native-clipboard/clipboard';
import { GroupService, Group } from '@routing/group/groupService';
import { useAppStore } from '../../store/appStore';
import { useRidersStore } from '../../store/ridersStore';
import { useRouteStore } from '@routing/client/routeStore';
import { useToastStore } from '../../store/toastStore';
import { EmberColors, EmberFonts, EmberRadius } from '../../theme/ember';
import EmberButton from '../../components/ember/EmberButton';
import EmberCard from '../../components/ember/EmberCard';
import EmberTopbar from '../../components/ember/EmberTopbar';
import { EmberIconButton } from '../../components/ember/EmberTopbar';
import { EmberAvatar } from '../../components/ember/EmberAvatar';
import InviteSheet from './sheets/InviteSheet';
import RideItSheet, { RideMode } from './sheets/RideItSheet';
import { useUnits, formatKm, formatSpeedKmh } from '../../utils/units';

function speedLabel(mps: number, units: 'km' | 'mi'): string {
  return formatSpeedKmh(mps * 3.6, units).toUpperCase();
}

export default function GroupDetailScreen({ navigation, route }: any) {
  const paramId: string | undefined = route?.params?.groupId;
  const storeGroupId = useAppStore((s) => s.groupId);
  const groupId = paramId ?? storeGroupId;
  const userId = useAppStore((s) => s.userId);
  const setGroupId = useAppStore((s) => s.setGroupId);
  const riders = useRidersStore((s) => s.riders);
  const routeData = useRouteStore((s) => s.route);
  const push = useToastStore((s) => s.push);
  const units = useUnits();

  const [group, setGroup] = useState<Group | null>(null);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [forkOpen, setForkOpen] = useState(false);

  useEffect(() => {
    if (!groupId) return;
    let live = true;
    new GroupService()
      .getGroup(groupId)
      .then((g) => {
        if (live) setGroup(g);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [groupId]);

  if (!groupId) {
    return (
      <SafeAreaView style={styles.safe}>
        <Text style={styles.empty}>No group selected.</Text>
      </SafeAreaView>
    );
  }

  const memberIds = group?.member_ids ?? [];
  const isAdmin = group ? group.created_by === userId : false;

  const copyCode = () => {
    try {
      Clipboard.setString(groupId);
    } catch {
      // Clipboard unavailable; toast still shows the code prefix.
    }
    push(`Code copied: ${groupId.slice(0, 8)}…`, 'success');
  };

  const leave = () => {
    // Local-only: no GroupService.leaveGroup endpoint exists to remove this
    // device from groups/{id}.member_ids server-side.
    useRidersStore.getState().unsubscribe();
    setGroupId(null);
    navigation.navigate('Home');
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <EmberTopbar
        title={group?.name ?? 'Group'}
        sub={`GROUP · ${memberIds.length} RIDERS`}
        onBack={() => navigation.goBack()}
        right={<EmberIconButton glyph="⇪" label="Invite riders" onPress={() => setInviteOpen(true)} />}
      />
      <ScrollView contentContainerStyle={styles.content}>
        <EmberCard style={styles.codeCard}>
          <View>
            <Text style={styles.klabel}>INVITE CODE</Text>
            <Text style={styles.code} accessibilityLabel={`Invite code ${groupId}`}>
              {`${groupId.slice(0, 4).toUpperCase()}…${groupId.slice(-4).toUpperCase()}`}
            </Text>
          </View>
          <View>
            <EmberButton title="Copy" variant="ghost" onPress={copyCode} accessibilityLabel="Copy invite code" />
          </View>
        </EmberCard>

        <View style={styles.statRow}>
          <View style={styles.stat}>
            <Text style={styles.statValue}>
              {routeData ? formatKm(routeData.distance_km, units) : '—'}
            </Text>
            <Text style={styles.statLabel}>ROUTE</Text>
          </View>
          <View style={styles.stat}>
            <Text style={styles.statValue}>{memberIds.length}</Text>
            <Text style={styles.statLabel}>RIDERS</Text>
          </View>
          <View style={styles.stat}>
            <Text style={[styles.statValue, styles.statGo]}>
              {routeData ? Math.round(routeData.safety_score * 100) : '—'}
            </Text>
            <Text style={styles.statLabel}>SAFETY</Text>
          </View>
        </View>

        <View style={styles.memberHead}>
          <Text style={styles.klabel}>MEMBERS</Text>
          <Text
            style={styles.manage}
            onPress={() => navigation.navigate('Crew', { groupId })}
            accessibilityLabel="Manage crew"
            accessibilityRole="button"
          >
            Manage →
          </Text>
        </View>
        <EmberCard style={styles.memberCard}>
          {memberIds.length === 0 ? (
            <Text style={styles.empty}>No members yet.</Text>
          ) : (
            memberIds.map((id, i) => {
              const entry = riders.get(id);
              const you = id === userId;
              const speed = entry ? speedLabel(entry.location.speed_mps, units) : null;
              const state = entry ? entry.markerState : null;
              const status =
                state === 'GREEN' ? `ONLINE${speed ? ` · ${speed}` : ''}`
                : state === 'GREY' ? 'STALE'
                : state === 'RED' ? 'FLAGGED'
                : 'OFFLINE';
              return (
                <View key={id} style={[styles.mrow, i === memberIds.length - 1 && styles.mrowLast]}>
                  <EmberAvatar label={you ? 'You' : id} size={40} />
                  <View style={styles.mt}>
                    <Text style={styles.mname}>
                      {you ? 'You' : `Rider ${id.slice(-4)}`}
                      {group?.created_by === id ? ' · Admin' : ''}
                    </Text>
                    <Text style={styles.msub}>{status}</Text>
                  </View>
                  <View style={[styles.sdot, state === 'GREEN' && styles.sdotOn]} />
                </View>
              );
            })
          )}
        </EmberCard>
        {isAdmin ? <Text style={styles.adminNote}>You are the admin of this group.</Text> : null}

        <View style={styles.ctaRow}>
          <View style={styles.half}>
            <EmberButton
              title="Plan route"
              onPress={() => navigation.navigate('Plan', { groupId })}
              accessibilityLabel="Plan route"
            />
          </View>
          <View style={styles.half}>
            <EmberButton
              title="▶ Live"
              variant="go"
              onPress={() => setForkOpen(true)}
              accessibilityLabel="Go live"
            />
          </View>
        </View>
        <EmberButton title="＋ Invite riders" variant="ghost" onPress={() => setInviteOpen(true)} accessibilityLabel="Invite riders" />
        <EmberButton title="Leave group" variant="quiet" onPress={leave} accessibilityLabel="Leave group" />
      </ScrollView>

      <InviteSheet visible={inviteOpen} groupId={groupId} onClose={() => setInviteOpen(false)} />
      <RideItSheet
        visible={forkOpen}
        groupName={group?.name ?? 'Ride'}
        onClose={() => setForkOpen(false)}
        onPick={(mode: RideMode) => {
          setForkOpen(false);
          navigation.navigate('Live', { groupId, mode });
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: EmberColors.bg1 },
  content: { paddingHorizontal: 20, paddingBottom: 30 },
  codeCard: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginTop: 12 },
  klabel: { fontFamily: EmberFonts.mono, fontSize: 10, letterSpacing: 1.8, color: EmberColors.t3, textTransform: 'uppercase' },
  code: { fontFamily: EmberFonts.mono, fontSize: 20, fontWeight: '700', letterSpacing: 2, color: EmberColors.t1, marginTop: 4 },
  statRow: { flexDirection: 'row', gap: 10, marginTop: 12 },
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
  statGo: { color: EmberColors.go },
  statUnit: { fontSize: 11, color: EmberColors.t3 },
  statLabel: { fontFamily: EmberFonts.mono, fontSize: 10, letterSpacing: 1, color: EmberColors.t3, marginTop: 2 },
  memberHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 18, marginBottom: 10 },
  manage: { fontFamily: EmberFonts.uiSemiBold, fontSize: 12.5, color: EmberColors.ember },
  memberCard: { paddingHorizontal: 16, paddingVertical: 6 },
  mrow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: EmberColors.hair },
  mrowLast: { borderBottomWidth: 0 },
  mt: { flex: 1 },
  mname: { fontFamily: EmberFonts.uiSemiBold, fontSize: 14.5, color: EmberColors.t1 },
  msub: { fontFamily: EmberFonts.mono, fontSize: 12, color: EmberColors.t3, marginTop: 2 },
  sdot: { width: 9, height: 9, borderRadius: 5, backgroundColor: EmberColors.t3 },
  sdotOn: { backgroundColor: EmberColors.go },
  adminNote: { fontFamily: EmberFonts.ui, fontSize: 12, color: EmberColors.t3, marginTop: 10 },
  ctaRow: { flexDirection: 'row', gap: 10, marginTop: 16, marginBottom: 10 },
  half: { flex: 1 },
  empty: { fontFamily: EmberFonts.ui, fontSize: 13, color: EmberColors.t3, textAlign: 'center', marginTop: 40 },
});
