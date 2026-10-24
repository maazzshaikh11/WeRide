/**
 * PlanWhen — step 3 of 3 (demo `plan-when`): day, roll-out time, who (members of the chosen crew), pace and the
 * stops added to the ride (searched places, added on the PlanStop step). "Create ride" writes the ride.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import type { StackScreenProps } from '@react-navigation/stack';
import type { RootStackParamList } from '../../navigation/types';
import { RIDING_STYLES, RidingStyle } from '../../models/domain';
import { createRide } from '../../services/rideService';
import { sendRideRequests } from '../../services/rideRequestService';
import AddRiderSheet from '../../sheets/AddRiderSheet';
import { useCrewsStore } from '../../store/crewsStore';
import { usePlanDraftStore } from '../../store/planDraftStore';
import { riderInitials, riderName, useProfileStore } from '../../store/profileStore';
import { useSessionStore } from '../../store/sessionStore';
import { useToastStore } from '../../store/toastStore';
import { colorForUid } from './crew/CrewAvatars';
import { useScaleBy } from '../../theme/responsive';
import { CAP } from '../../theme/textPolicy';
import { useStyles, useTheme } from '../../theme/ThemeProvider';
import { Avatar, Button, Card, Chip, Icon, List, ListItem, PressableScale, Screen, Segmented } from '../../ui';
import { MAX_TIME_MIN, MIN_TIME_MIN, TIME_STEP_MIN, clockParts, dayChips, startMsFor } from '../../utils/planWhen';
import { distanceAlongPathKm, pairsToPoints } from '../../utils/routeGeo';
import { shortPlace } from '../../utils/rides';
import StepHeader from './parts/StepHeader';

type Props = StackScreenProps<RootStackParamList, 'PlanWhen'>;

/** The initials of a rider added by name. */
function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length > 1) return (parts[0][0] + parts[1][0]).toUpperCase();
  return name.trim().slice(0, 2).toUpperCase();
}

export default function PlanWhenScreen({ navigation }: Props) {
  const { colors, type } = useTheme();
  const sz = useScaleBy();
  const styles = useStyles(({ colors: c, type: t }) => ({
    label: { ...t.label, marginTop: 24, marginBottom: 8 },
    wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    timeCard: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    stepBtn: { width: 52, height: 52, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: c.card, borderWidth: 1.5, borderColor: c.line },
    ampm: { fontSize: 20, letterSpacing: 0 },
    err: { ...t.sm, color: c.bad, marginTop: 8 },
    solo: { ...t.sm },
    hint: { ...t.sm, marginTop: 8 },
  }));
  const uid = useSessionStore((s) => s.uid);
  const crews = useCrewsStore((s) => s.crews);
  const byId = useProfileStore((s) => s.byId);
  const me = useProfileStore((s) => s.me);
  const ensure = useProfileStore((s) => s.ensure);
  const push = useToastStore((s) => s.push);
  const draft = usePlanDraftStore();
  const { setCrew, setDay, stepTime, toggleInvitee, toggleAddedMember, setPace, removeStop } = draft;

  const [now] = useState(() => new Date());
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [addRiderOpen, setAddRiderOpen] = useState(false);

  const crew = crews.find((c) => c.id === draft.crewId) ?? null;
  const others = useMemo(() => (crew ? crew.member_ids.filter((m) => m !== uid) : []), [crew, uid]);

  // Default: the rider's first crew, everyone invited (until they choose themselves).
  useEffect(() => {
    if (draft.crewTouched || draft.crewId || crews.length === 0) return;
    const first = crews[0];
    setCrew(first.id, first.member_ids.filter((m) => m !== uid), false);
  }, [crews, uid, draft.crewTouched, draft.crewId, setCrew]);

  // Re-apply the chosen day on entry: a draft that already points at Today with
  // a time that has passed snaps forward to the next slot (see setDay), so the
  // rider can start now instead of landing on a blocked Create button.
  const dayOffset = draft.dayOffset;
  useEffect(() => {
    setDay(dayOffset);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- entry snap only; day taps go through setDay directly
  }, []);

  useEffect(() => {
    void ensure(others);
  }, [others, ensure]);

  const path = useMemo(() => (draft.route ? pairsToPoints(draft.route.path_points) : []), [draft.route]);
  const startMs = startMsFor(draft.dayOffset, draft.timeMin, now);
  const inPast = startMs <= Date.now();
  const clock = clockParts(draft.timeMin);

  const create = async () => {
    if (!draft.destination || !draft.route || creating || inPast) return;
    setCreating(true);
    setError(null);
    try {
      const stops = [...draft.stops].sort(
        (a, b) => (distanceAlongPathKm(path, a) ?? 0) - (distanceAlongPathKm(path, b) ?? 0),
      );
      const rideName = `${shortPlace(draft.destination.label) ?? 'New'} Run`;
      const rideId = await createRide({
        name: rideName,
        crewId: crew?.id ?? null,
        start: draft.start,
        destination: draft.destination,
        stops,
        startTimeMs: startMs,
        pace: draft.pace,
        invitedIds: draft.invitees.filter((u) => others.includes(u)),
        meetup: draft.start,
        route: { distanceKm: draft.route.distance_km, etaMinutes: draft.route.eta_minutes, safetyScore: draft.route.safety_score, path, turnSteps: draft.route.turn_steps },
      });
      // Riders added by name get a request; they have to accept it before they ride along.
      if (draft.addedMembers.length) {
        await sendRideRequests(rideId, draft.addedMembers, uid ?? '', me?.name ?? 'A rider', rideName)
          .catch(() => push('Some riders were not invited — add them again', 'warn'));
      }
      navigation.replace('PlanDone', { rideId });
    } catch {
      setError('Could not create the ride. Check your connection and try again.');
      push('Could not create the ride', 'error');
    } finally {
      setCreating(false);
    }
  };

  if (!draft.destination || !draft.route) {
    return (
      <Screen testID="screen-PlanWhen">
        <StepHeader step={3} title="When, and with whom?" onBack={() => navigation.goBack()} />
        <Text style={[type.body, { marginTop: 24 }]}>Choose where you are riding and a route first.</Text>
        <Button label="Start over" variant="soft" onPress={() => navigation.navigate('PlanWhere')} style={{ marginTop: 16 }} />
      </Screen>
    );
  }

  const chips = dayChips(now);

  return (
    <>
    <Screen
      testID="screen-PlanWhen"
      cta={<Button label="Create ride" loading={creating} disabled={inPast} onPress={create} testID="create-ride" />}
    >
      <StepHeader step={3} title="When, and with whom?" onBack={() => navigation.goBack()} />

      <Text style={styles.label}>DAY</Text>
      <View style={styles.wrap}>
        {chips.map((d) => (
          <Chip key={d.offset} label={d.label} on={draft.dayOffset === d.offset} onPress={() => setDay(d.offset)} testID={`day-${d.offset}`} />
        ))}
      </View>

      <Text style={styles.label}>ROLL-OUT TIME</Text>
      <Card>
        <View style={styles.timeCard}>
          <PressableScale
            onPress={() => stepTime(-TIME_STEP_MIN)}
            haptic="select"
            disabled={draft.timeMin <= MIN_TIME_MIN}
            accessibilityRole="button"
            accessibilityLabel="Earlier by 15 minutes"
            style={styles.stepBtn}
            testID="time-minus"
          >
            <Icon name="minus" size={22} color={colors.ink} />
          </PressableScale>
          <Text style={[type.num, { fontSize: sz(46), lineHeight: sz(50), letterSpacing: -sz(46) * 0.04 }]} maxFontSizeMultiplier={CAP.fixed} adjustsFontSizeToFit numberOfLines={1} minimumFontScale={0.7} accessibilityLabel={`Roll out at ${clock.hh}:${clock.mm} ${clock.ampm}`} testID="time-value">
            {`${clock.hh}:${clock.mm}`}
            <Text style={styles.ampm}>{` ${clock.ampm}`}</Text>
          </Text>
          <PressableScale
            onPress={() => stepTime(TIME_STEP_MIN)}
            haptic="select"
            disabled={draft.timeMin >= MAX_TIME_MIN}
            accessibilityRole="button"
            accessibilityLabel="Later by 15 minutes"
            style={styles.stepBtn}
            testID="time-plus"
          >
            <Icon name="plus" size={22} color={colors.ink} />
          </PressableScale>
        </View>
      </Card>
      {inPast ? (
        <Text style={styles.err} accessibilityLiveRegion="polite" testID="time-past">
          That time has already passed. Pick a later time or another day.
        </Text>
      ) : null}

      {crews.length > 0 ? <Text style={styles.label}>WHICH CREW</Text> : null}
      {crews.length > 0 ? (
        <View style={styles.wrap}>
          <Chip label="Solo" on={!crew} onPress={() => setCrew(null, [])} testID="crew-solo" />
          {crews.map((c) => (
            <Chip key={c.id} label={c.name} on={crew?.id === c.id} onPress={() => setCrew(c.id, c.member_ids.filter((m) => m !== uid))} testID={`crew-${c.id}`} />
          ))}
        </View>
      ) : null}
      <Text style={styles.label}>{crew ? `CREW ∙ ${draft.invitees.length} INVITED` : 'RIDERS'}</Text>
      {crew ? (
        others.length > 0 ? (
          <View style={styles.wrap}>
            {others.map((m) => {
              const on = draft.invitees.includes(m);
              return (
                <Chip
                  key={m}
                  label={riderName(byId, m, uid)}
                  on={on}
                  onPress={() => toggleInvitee(m)}
                  icon={<Avatar size={28} ring={false} initials={riderInitials(byId, m)} color={colorForUid(m)} />}
                  testID={`invitee-${m}`}
                />
              );
            })}
          </View>
        ) : (
          <Text style={styles.solo}>You’re the only rider in this crew so far.</Text>
        )
      ) : (
        <Text style={styles.solo} testID="solo-note">
          {crews.length === 0 ? 'You’re not in a crew yet. You’ll get a code to share with the riders you want along.' : 'A solo ride. You’ll get a code to share if someone joins you.'}
        </Text>
      )}

      {/* Riders added by name: they get a request and have to accept it. */}
      {draft.addedMembers.length > 0 ? (
        <View style={styles.wrap}>
          {draft.addedMembers.map((m) => (
            <Chip
              key={m.uid}
              label={m.name}
              on
              onPress={() => toggleAddedMember(m.uid, m.name)}
              icon={<Avatar size={28} ring={false} initials={initialsOf(m.name)} color={colorForUid(m.uid)} />}
              testID={`added-${m.uid}`}
            />
          ))}
        </View>
      ) : null}
      <Button
        label="Add a rider by name"
        variant="soft"
        style={{ marginTop: 12, alignSelf: 'flex-start' }}
        leading={<Icon name="plus" size={18} color={colors.ink} />}
        accessibilityLabel="Add a rider by name"
        onPress={() => setAddRiderOpen(true)}
        testID="add-rider"
      />

      <Text style={styles.label}>PACE</Text>
      <Segmented<RidingStyle> options={RIDING_STYLES.map((p) => ({ value: p, label: p }))} value={draft.pace} onChange={setPace} testID="pace" />

      <Text style={styles.label}>STOPS</Text>
      <List>
        {draft.stops.map((st, i) => {
          const km = distanceAlongPathKm(path, st);
          return (
            <ListItem
              key={st.id}
              first={i === 0}
              icon="pin"
              title={shortPlace(st.label) ?? st.label}
              subtitle={km != null ? `after ${Math.round(km)} km` : st.label}
              right={(
                <PressableScale
                  onPress={() => removeStop(st.id)}
                  haptic="tap"
                  accessibilityRole="button"
                  accessibilityLabel={`Remove ${st.label}`}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  testID={`remove-stop-${i}`}
                >
                  <Icon name="trash" size={20} color={colors.ink3} />
                </PressableScale>
              )}
            />
          );
        })}
        <ListItem
          icon="plus"
          title="Add a stop"
          subtitle="Fuel, chai or any place — search and pick it"
          onPress={() => navigation.navigate('PlanStop')}
          testID="add-stop"
        />
      </List>

      {error ? (
        <Text style={styles.err} accessibilityLiveRegion="polite" testID="create-error">{error}</Text>
      ) : null}
    </Screen>
    <AddRiderSheet
      visible={addRiderOpen}
      onClose={() => setAddRiderOpen(false)}
      existingUids={[...(uid ? [uid] : []), ...(crew ? others : []), ...draft.addedMembers.map((m) => m.uid)]}
      onInvite={(rider) => toggleAddedMember(rider.uid, rider.name)}
    />
    </>
  );
}
