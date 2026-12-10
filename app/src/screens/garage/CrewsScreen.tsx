/**
 * Crews tab (demo `crews`): the rider's real crews as cards (name, riders, avatar stack, the crew's next ride and
 * time, a "Ride tomorrow" pill within 24 h), with "Join with code" and "Start a crew" underneath.
 */
import React, { useState } from 'react';
import { Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import type { Crew, Ride } from '../../models/domain';
import NewCrewSheet from '../../sheets/NewCrewSheet';
import { useCrewsStore } from '../../store/crewsStore';
import { useRidesStore } from '../../store/ridesStore';
import { useSessionStore } from '../../store/sessionStore';
import { useStyles, useTheme } from '../../theme/ThemeProvider';
import { Button, Card, Icon, Pill, PressableScale, Screen, Skeleton } from '../../ui';
import { formatWhen, nextCrewRide, rideDelayLabel, startsWithin24h } from '../../utils/crewRides';
import { useNow } from '../../utils/useNow';
import CrewAvatars from './crew/CrewAvatars';

/** Loose on purpose: this is a tab screen (the tab navigator's own prop type is wider than what it needs). */
interface Props {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  navigation?: { navigate?: (...args: any[]) => void };
}

export const ridersLabel = (n: number) => `${n} ${n === 1 ? 'rider' : 'riders'}`;

function CrewCard({ crew, ride, now, meUid, onPress }: { crew: Crew; ride: Ride | null; now: number; meUid: string | null; onPress: () => void }) {
  const { colors, type } = useTheme();
  const s = useStyles(({ colors: c }) => ({
    card: { backgroundColor: c.card, borderRadius: 20, borderWidth: 1, borderColor: c.line, padding: 15 },
  }));
  const when = ride ? (ride.start_time_ms != null ? `${formatWhen(ride.start_time_ms, now)} ∙ ${ride.name}` : ride.name) : 'No ride planned';
  const soon = startsWithin24h(ride, now);
  return (
    <PressableScale onPress={onPress} scaleTo={0.985} style={s.card} accessibilityRole="button"
      accessibilityLabel={`${crew.name}, ${ridersLabel(crew.member_ids.length)}, ${when}`} testID={`crew-card-${crew.id}`}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <CrewAvatars uids={crew.member_ids} meUid={meUid} max={3} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={type.h3} numberOfLines={1}>{crew.name}</Text>
          <Text style={[type.sm, { marginTop: 4 }]} numberOfLines={1}>{`${ridersLabel(crew.member_ids.length)} ∙ code ${crew.join_code}`}</Text>
        </View>
        <Pill tone="ink" label={ride?.status === 'live' ? 'Live' : soon ? (rideDelayLabel(ride, now) || 'Ride today') : ride ? 'Planned' : 'Idle'} />
      </View>
      <View style={{ marginTop: 14, paddingTop: 12, borderTopWidth: 1, borderColor: colors.line, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Text style={[type.sm, { flex: 1 }]} numberOfLines={1}>{when}</Text>
        <Text style={type.smStrong}>Open</Text><Icon name="chev" size={16} color={colors.ink} />
      </View>
    </PressableScale>
  );
}

function CardSkeleton() {
  return (
    <Card>
      <Skeleton width="55%" height={24} />
      <Skeleton width="25%" height={14} style={{ marginTop: 12 }} />
      <Skeleton width="45%" height={28} radius={14} style={{ marginTop: 16 }} />
      <Skeleton width="60%" height={14} style={{ marginTop: 14 }} />
    </Card>
  );
}

export default function CrewsScreen({ navigation }: Props) {
  const { colors, type } = useTheme();
  const crews = useCrewsStore((s) => s.crews);
  const loaded = useCrewsStore((s) => s.loaded);
  const error = useCrewsStore((s) => s.error);
  const rides = useRidesStore((s) => s.rides);
  const uid = useSessionStore((s) => s.uid);
  const [newOpen, setNewOpen] = useState(false);
  const now = useNow();
  const nextRide = crews.map((c) => nextCrewRide(rides, c.id, now)).find((r) => r != null) ?? null;

  return (
    <View style={{ flex: 1 }}>
      <Screen tabs testID="screen-Crews">
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <View style={{ flex: 1 }}><Text style={type.label}>YOUR PEOPLE</Text><Text style={[type.h1, { marginTop: 8 }]} accessibilityRole="header">Crews</Text></View>
          <PressableScale onPress={() => navigation?.navigate?.('Join', { scan: true })} accessibilityRole="button" accessibilityLabel="Scan a crew code" testID="crews-join" style={{ width: 44, height: 44, borderRadius: 22, borderWidth: 1, borderColor: colors.line2, backgroundColor: colors.card, alignItems: 'center', justifyContent: 'center' }}>
            <Svg width={22} height={22} viewBox="0 0 24 24"><Path d="M4 9V5a1 1 0 0 1 1-1h4M15 4h4a1 1 0 0 1 1 1v4M20 15v4a1 1 0 0 1-1 1h-4M9 20H5a1 1 0 0 1-1-1v-4M4 12h16" stroke={colors.ink} strokeWidth={2} fill="none" strokeLinecap="round" /></Svg>
          </PressableScale>
          <Button label="+" accessibilityLabel="Start a crew" variant="dark" size="sm" onPress={() => setNewOpen(true)} testID="crews-new" />
        </View>
        <View style={{ marginTop: 22, padding: 20, borderRadius: 24, backgroundColor: '#1d1917', overflow: 'hidden' }}>
          {!nextRide ? <Svg pointerEvents="none" style={{ position: 'absolute', top: 20, right: 0, opacity: 0.9 }} width="65%" height={100} viewBox="0 0 220 100" preserveAspectRatio="none"><Path d="M0 82 C35 83 40 20 78 30 S135 78 160 53 S194 12 220 22" fill="none" stroke="#ff4d00" strokeWidth={3} strokeDasharray="1 10" strokeLinecap="round" /></Svg> : null}
          <Text style={[type.label, { color: '#bdb4a9' }]}>NEXT GROUP RIDE</Text>
          <Text style={[type.h2, { color: '#fffaf1', marginTop: 6 }]}>{nextRide ? nextRide.name : 'Nothing planned'}</Text>
          <Text style={[type.sm, { color: '#c4bbb1', marginTop: 6 }]}>{nextRide ? (nextRide.start_time_ms ? formatWhen(nextRide.start_time_ms, now) : 'Upcoming group ride') : 'Choose a crew and plan your next ride together.'}</Text>
          <PressableScale accessibilityRole="button" accessibilityLabel="Plan a crew ride" onPress={() => navigation?.navigate?.('PlanWhere')} style={{ marginTop: 16, minHeight: 52, borderRadius: 26, backgroundColor: '#ff4d00', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 }}><Text style={[type.button, { color: '#191614' }]}>Plan a crew ride</Text><Icon name="chev" size={20} color="#191614" /></PressableScale>
        </View>

        <View style={{ gap: 12, marginTop: 24 }}>
          {!loaded ? (
            <View testID="crews-loading" style={{ gap: 12 }} accessibilityLabel="Loading your crews" accessibilityLiveRegion="polite">
              <CardSkeleton />
              <CardSkeleton />
            </View>
          ) : crews.length > 0 ? (
            crews.map((c) => (
              <CrewCard
                key={c.id}
                crew={c}
                ride={nextCrewRide(rides, c.id, now)}
                now={now}
                meUid={uid}
                onPress={() => navigation?.navigate?.('Crew', { crewId: c.id })}
              />
            ))
          ) : error ? (
            <Card testID="crews-error">
              <Text style={type.h3} accessibilityLiveRegion="polite">Can't load your crews</Text>
              <Text style={[type.sm, { marginTop: 6 }]}>Check your connection. Your crews will appear here once you're back online; you can still join or start one below.</Text>
            </Card>
          ) : (
            <Card testID="crews-empty" style={{ alignItems: 'flex-start', paddingVertical: 24 }}>
              <View style={{ width: 48, height: 48, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.card2 }}>
                <Icon name="crews" size={24} color={colors.ink} />
              </View>
              <Text style={[type.h3, { marginTop: 12 }]}>No crews yet</Text>
              <Text style={[type.sm, { marginTop: 6 }]}>A crew is the group you ride with. Start one and share its code, or join a friend's with the code they sent you.</Text>
            </Card>
          )}
        </View>


      </Screen>
      <NewCrewSheet
        visible={newOpen}
        onClose={() => setNewOpen(false)}
        onCreated={(crewId) => navigation?.navigate?.('Crew', { crewId })}
      />
    </View>
  );
}
