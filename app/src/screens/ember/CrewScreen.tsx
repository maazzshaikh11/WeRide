/**
 * CrewScreen — Ember crew management (prototype v-crew).
 * Members from the real group document + live presence from ridersStore.
 * STUB: removing a rider has no GroupService endpoint
 * (missing: groups/{id}.member_ids arrayRemove API) — the button names
 * this instead of pretending to remove anyone.
 */
import React, { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { GroupService, Group } from '@routing/group/groupService';
import { useAppStore } from '../../store/appStore';
import { useRidersStore } from '../../store/ridersStore';
import { useToastStore } from '../../store/toastStore';
import { EmberColors, EmberFonts } from '../../theme/ember';
import EmberButton from '../../components/ember/EmberButton';
import EmberCard from '../../components/ember/EmberCard';
import EmberTopbar from '../../components/ember/EmberTopbar';
import { EmberAvatar } from '../../components/ember/EmberAvatar';
import InviteSheet from './sheets/InviteSheet';

export default function CrewScreen({ navigation, route }: any) {
  const paramId: string | undefined = route?.params?.groupId;
  const storeGroupId = useAppStore((s) => s.groupId);
  const groupId = paramId ?? storeGroupId;
  const userId = useAppStore((s) => s.userId);
  const riders = useRidersStore((s) => s.riders);
  const push = useToastStore((s) => s.push);

  const [group, setGroup] = useState<Group | null>(null);
  const [inviteOpen, setInviteOpen] = useState(false);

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

  const memberIds = group?.member_ids ?? [];
  const iAmAdmin = group?.created_by === userId;

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <EmberTopbar title="Crew" sub={group?.name ?? ''} onBack={() => navigation.goBack()} />
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.klabel}>{memberIds.length} RIDERS</Text>
        <EmberCard style={styles.card}>
          {memberIds.map((id, i) => {
            const you = id === userId;
            const live = riders.has(id);
            const admin = group?.created_by === id;
            return (
              <View key={id} style={[styles.mrow, i === memberIds.length - 1 && styles.mrowLast]}>
                <EmberAvatar label={you ? 'You' : id} size={42} />
                <View style={styles.mt}>
                  <Text style={styles.mname}>{you ? 'You' : `Rider ${id.slice(-4)}`}</Text>
                  <Text style={styles.msub}>
                    {admin ? 'ADMIN' : 'MEMBER'} · {live ? 'ONLINE' : 'OFFLINE'}
                  </Text>
                </View>
                {iAmAdmin && !you ? (
                  <Text
                    style={styles.remove}
                    onPress={() =>
                      push('Removing riders needs a groups/{id} member-removal endpoint — not available yet', 'warn')
                    }
                    accessibilityLabel={`Remove rider ${id.slice(-4)}`}
                    accessibilityRole="button"
                  >
                    Remove
                  </Text>
                ) : null}
                {admin ? <Text style={styles.adminChip}>👑 ADMIN</Text> : null}
              </View>
            );
          })}
        </EmberCard>
        <View style={styles.cta}>
          <EmberButton title="＋ Invite riders" onPress={() => setInviteOpen(true)} accessibilityLabel="Invite riders" />
        </View>
        <Text style={styles.note}>Only admins can remove riders or end the ride for everyone.</Text>
      </ScrollView>
      <InviteSheet visible={inviteOpen} groupId={groupId} onClose={() => setInviteOpen(false)} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: EmberColors.bg1 },
  content: { paddingHorizontal: 20, paddingBottom: 30 },
  klabel: {
    fontFamily: EmberFonts.mono,
    fontSize: 10,
    letterSpacing: 1.8,
    color: EmberColors.t3,
    textTransform: 'uppercase',
    marginTop: 18,
    marginBottom: 10,
  },
  card: { paddingHorizontal: 16, paddingVertical: 6 },
  mrow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: EmberColors.hair },
  mrowLast: { borderBottomWidth: 0 },
  mt: { flex: 1 },
  mname: { fontFamily: EmberFonts.uiSemiBold, fontSize: 14.5, color: EmberColors.t1 },
  msub: { fontFamily: EmberFonts.mono, fontSize: 11.5, color: EmberColors.t3, marginTop: 2 },
  remove: { fontFamily: EmberFonts.ui, fontSize: 12.5, color: EmberColors.t3, padding: 8 },
  adminChip: { fontFamily: EmberFonts.mono, fontSize: 10, color: EmberColors.warn },
  cta: { marginTop: 16 },
  note: { fontFamily: EmberFonts.ui, fontSize: 12, lineHeight: 20, color: EmberColors.t3, marginTop: 12 },
});
