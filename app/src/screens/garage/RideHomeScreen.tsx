/**
 * RideHome — the Ride tab (demo `REG.home`, docs/DEMO_PARITY_SPEC.md §3): date + greeting + avatar, weather,
 * a hero for the rider's next ride (by status), route intel, other upcoming rides, "Where next?" and the
 * crew pulse. Everything comes from the rider's real rides / profiles / hazard clusters; sections with no
 * data are left out.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, ScrollView, StatusBar, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Path } from 'react-native-svg';
import type { BottomTabScreenProps } from '@react-navigation/bottom-tabs';
import type { CompositeScreenProps } from '@react-navigation/native';
import type { StackScreenProps } from '@react-navigation/stack';
import type { GarageTabParamList, RootStackParamList } from '../../navigation/types';
import type { Crew, Place, Ride, RideLog, RsvpStatus } from '../../models/domain';
import { setRideStatus, setRsvp, routeStatsOf } from '../../services/rideService';
import { getMeetupSpot, saveMeetupSpot } from '../../services/savedPlaces';
import { useAppStore } from '../../store/appStore';
import { useCrewsStore } from '../../store/crewsStore';
import { usePlanDraftStore } from '../../store/planDraftStore';
import { usePrefsStore } from '../../store/prefsStore';
import { useRideLogsStore } from '../../store/rideLogsStore';
import { riderName, riderInitials, useProfileStore } from '../../store/profileStore';
import { useRidesStore } from '../../store/ridesStore';
import { resetRideSession } from '../../store/rideSession';
import { useSessionStore } from '../../store/sessionStore';
import { useToastStore } from '../../store/toastStore';
import { colorForUid } from './crew/CrewAvatars';
import { useStyles, useTheme } from '../../theme/ThemeProvider';
import { Avatar, Button, Card, Icon, IconWell, List, ListItem, PressableScale, SectionLabel, Skeleton } from '../../ui';
import { MapSketch, pointsFromFlat } from '../../ui/MapSketch';
import { intelSummary } from '../../utils/intel';
import { getPermissionStatus } from '../../services/permissionsService';
import { getMyPosition, type Position } from '../../utils/myPosition';
import { reverseGeocode } from '../../utils/geocode';
import Logo from '../../components/Logo';
import { buildPulse } from '../../utils/pulse';
import { pastDestinations, pickNextRide, rideStartPlace, upcomingRides } from '../../utils/rideHero';
import { planPointsOf } from '../../utils/ridePoints';
import { greetingFor } from '../../utils/rides';
import { agoLabel, headerLabel, ticketWhen } from '../../utils/planWhen';
import { formatDistance, formatDuration, formatSpeed } from '../../utils/units';
import { fetchWeather, Weather } from '../../utils/weather';

import IntelSheet from '../../sheets/IntelSheet';
import RideInfoSheet from '../../sheets/RideInfoSheet';
import NewCrewSheet from '../../sheets/NewCrewSheet';
import AvatarRow from './parts/AvatarRow';
import RideHero, { EmptyHero } from './parts/RideHero';
import HeroButton from './parts/HeroButton';
import MeetupSpotSheet from './parts/MeetupSpotSheet';
import HomeMap, { type HomeMapHandle } from './parts/HomeMap';
import HomeSheet, { type HomeSheetHandle } from './parts/HomeSheet';
import { useActiveClusters } from './parts/useActiveClusters';
import RideRequestCard from './parts/RideRequestCard';
import { useRideDocs } from './parts/useRideDocs';
import { useNow } from '../../utils/useNow';

type Props = CompositeScreenProps<BottomTabScreenProps<GarageTabParamList, 'Ride'>, StackScreenProps<RootStackParamList>>;
const EMPTY_LOGS: RideLog[] = [];

export default function RideHomeScreen({ navigation }: Props) {
  const { colors, type } = useTheme();
  const insets = useSafeAreaInsets();
  const homeSheet = useRef<HomeSheetHandle>(null);
  const homeMap = useRef<HomeMapHandle>(null);
  const collapseHome = useCallback(() => homeSheet.current?.collapse(), []);
  const [homeFocused, setHomeFocused] = useState(() => navigation.isFocused?.() ?? true);
  useEffect(() => {
    const onFocus = navigation.addListener?.('focus', () => setHomeFocused(true));
    const onBlur = navigation.addListener?.('blur', () => setHomeFocused(false));
    return () => { onFocus?.(); onBlur?.(); };
  }, [navigation]);
  const styles = useStyles(({ colors: c, type: t }) => ({
    head: { flexDirection: 'row', alignItems: 'center', marginBottom: 16, gap: 10 },
    headText: { flex: 1, minWidth: 0 },
    greeting: { ...t.h1, marginTop: 8 },
    avatarBtn: { width: 56, height: 56, borderRadius: 28 },
    intelRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 14 },
    intelText: { flex: 1, minWidth: 0 },
    intelBody: { ...t.sm, marginTop: 8 },
    homeSection: { marginTop: 20, marginBottom: 8 },
    crewActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    crewAction: { flexGrow: 1 },
    crewCard: { gap: 10 },
    tripThumbnail: { width: 68, borderRadius: 10 },
    secondaryAction: { marginTop: 12 },
    pulse: { gap: 12 },
    pulseRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    pulseText: { ...t.smStrong, flex: 1 },
    pulseWhen: { ...t.sm },
    link: { ...t.smStrong, textDecorationLine: 'underline', textDecorationColor: c.pri, textDecorationStyle: 'solid' },
  }));

  const uid = useSessionStore((s) => s.uid);
  const units = usePrefsStore((s) => s.prefs.units);
  const hasContact = usePrefsStore((s) => s.contacts.length > 0);
  const { rides, loaded, error } = useRidesStore();
  const { crews, loaded: crewsLoaded, error: crewsError } = useCrewsStore();
  const me = useProfileStore((s) => s.me);
  const byId = useProfileStore((s) => s.byId);
  const ensure = useProfileStore((s) => s.ensure);
  const push = useToastStore((s) => s.push);
  const now = useNow();

  // The rider's own ride logs: a finished ride only leads once there is a recap to open.
  const logOwner = useRideLogsStore((s) => s.uid);
  const logs = useRideLogsStore((s) => s.uid === uid ? s.logs : EMPTY_LOGS);
  const logsLoaded = useRideLogsStore((s) => s.loaded);
  const logsError = useRideLogsStore((s) => s.error);
  const watchLogs = useRideLogsStore((s) => s.watch);
  useEffect(() => {
    if (!uid) return undefined;
    return watchLogs(uid);
  }, [uid, watchLogs]);
  const logIds = useMemo(() => new Set(logs.map((l) => l.ride_id)), [logs]);

  const ride = useMemo(() => pickNextRide(rides, now, logIds), [rides, now, logIds]);
  const others = useMemo(() => upcomingRides(rides, now, ride?.id), [rides, now, ride?.id]);
  const destinations = useMemo(() => pastDestinations(rides, logs, 20), [rides, logs]);
  const latestLog = logs[0];
  const latestTrack = useMemo(() => pointsFromFlat(latestLog?.track ?? []), [latestLog?.track]);
  const homeCrew = crews[0];
  const crew = ride?.crew_id ? crews.find((c) => c.id === ride.crew_id) ?? null : null;
  const docs = useRideDocs(ride?.id ?? null);
  const clusters = useActiveClusters(ride ? [ride.id] : []);
  const rideStats = ride ? routeStatsOf(ride) : null;
  const intel = useMemo(() => intelSummary(clusters, rideStats?.safety_score ?? null), [clusters, rideStats]);

  // Profiles for everyone in the next ride and the people in the pulse.
  useEffect(() => {
    void ensure(ride?.member_ids ?? []);
  }, [ride, ensure]);

  // Weather at the next ride's start, else where the rider is. Hidden if anything fails.
  const [weather, setWeather] = useState<Weather | null>(null);
  const [currentPlace, setCurrentPlace] = useState<string | null>(null);
  const [currentPosition, setCurrentPosition] = useState<Position | null | undefined>(undefined);
  const [locationVersion, setLocationVersion] = useState(0);
  const refreshPosition = useCallback(() => setLocationVersion((v) => v + 1), []);
  useEffect(() => {
    if (!homeFocused) return undefined;
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') setLocationVersion((v) => v + 1);
    }, 120_000);
    return () => clearInterval(timer);
  }, [homeFocused]);
  useEffect(() => {
    if (!homeFocused) return undefined;
    let alive = true;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const locate = async (attempt: number) => {
      const position = await getMyPosition();
      if (!alive) return;
      setCurrentPosition(position);
      if (!position) {
        setCurrentPlace(null);
        // A cold GPS start can exceed the first request. Don't repeat a
        // permission prompt or wait for the two-minute weather refresh.
        if (attempt < 2 && await getPermissionStatus('location') === 'granted' && alive) {
          retry = setTimeout(() => {
            if (alive && AppState.currentState === 'active') void locate(attempt + 1).catch(clearLocation);
          }, attempt === 0 ? 1500 : 5000);
        }
        return;
      }
      const label = await reverseGeocode(position.lat, position.lng).catch(() => null);
      if (alive) setCurrentPlace(label);
    };
    const clearLocation = () => { if (alive) { setCurrentPosition(null); setCurrentPlace(null); } };
    void locate(0).catch(clearLocation);
    return () => { alive = false; if (retry) clearTimeout(retry); };
  }, [homeFocused, locationVersion]);
  const startPlace = ride ? rideStartPlace(ride) : null;
  const wLat = startPlace?.lat;
  const wLng = startPlace?.lng;
  const weatherLat = wLat ?? currentPosition?.lat;
  const weatherLng = wLng ?? currentPosition?.lng;
  useEffect(() => {
    let alive = true;
    (async () => {
      const at = weatherLat != null && weatherLng != null ? { lat: weatherLat, lng: weatherLng } : null;
      const w = at ? await fetchWeather(at.lat, at.lng) : null;
      if (alive) setWeather(w);
    })().catch(() => alive && setWeather(null));
    return () => {
      alive = false;
    };
  }, [weatherLat, weatherLng]);

  const [intelOpen, setIntelOpen] = useState(false);
  const [infoRide, setInfoRide] = useState<Ride | null>(null);
  const [newCrewOpen, setNewCrewOpen] = useState(false);
  const [meetupOpen, setMeetupOpen] = useState(false);
  const [meetup, setMeetup] = useState(() => ({ uid, spot: uid ? getMeetupSpot(uid) : null }));
  const meetupSpot = meetup.uid === uid ? meetup.spot : null;
  useEffect(() => {
    setMeetup({ uid, spot: uid ? getMeetupSpot(uid) : null });
  }, [uid]);

  // ── actions ──
  const enterRide = useCallback(
    (r: Ride, fresh: boolean) => {
      if (fresh || useAppStore.getState().groupId !== r.id) {
        resetRideSession();
        useAppStore.getState().setGroupId(r.id);
      }
    },
    [],
  );
  const fail = useCallback((what: string) => () => push(`${what}. Check your connection and try again.`, 'error'), [push]);

  const onRsvp = async (s: RsvpStatus) => {
    if (!ride || !uid) return;
    try {
      await setRsvp(ride.id, uid, s);
      push(s === 'going' ? 'You’re going' : s === 'maybe' ? 'Marked maybe' : 'Marked can’t make it', s === 'going' ? 'success' : 'info');
    } catch {
      fail('Could not save your answer')();
    }
  };
  const onGoMeetup = () => {
    if (!ride) return;
    if (ride.status === 'planned') setRideStatus(ride.id, 'meetup').catch(fail('Could not open the meetup'));
    enterRide(ride, true);
    navigation.navigate('Meetup', { groupId: ride.id });
  };
  const onRollCall = () => {
    if (!ride) return;
    enterRide(ride, true);
    navigation.navigate('Meetup', { groupId: ride.id });
  };
  // An upcoming ride that is not the hero (e.g. a planned ride starting now
  // while another crew's roll call holds the hero): open its roll call so it
  // becomes the hero and can be rolled out. Opening a planned ride flips it to
  // meetup for everybody, exactly like the hero's own button.
  const onOpenRide = (r: Ride) => {
    if (r.status === 'planned') setRideStatus(r.id, 'meetup').catch(fail('Could not open the meetup'));
    enterRide(r, true);
    setInfoRide(null);
    navigation.navigate('Meetup', { groupId: r.id });
  };
  const onRejoin = () => {
    if (!ride) return;
    enterRide(ride, false);
    navigation.navigate('Live', { groupId: ride.id });
  };
  const onRecap = () => ride && navigation.navigate('Recap', { rideId: ride.id });
  const planFresh = (preferredCrew?: Crew, start?: Place) => {
    const draft = usePlanDraftStore.getState();
    draft.reset();
    if (preferredCrew) draft.setCrew(preferredCrew.id, preferredCrew.member_ids.filter((id) => id !== uid));
    if (start) draft.setStart(start);
    navigation.navigate('PlanWhere');
  };
  const replan = (d: { label: string; lat: number; lng: number }) => {
    usePlanDraftStore.getState().prefill({ label: d.label, lat: d.lat, lng: d.lng });
    navigation.navigate('PlanRoute');
  };
  const saveMeetup = (place: Place) => {
    if (!uid || !saveMeetupSpot(uid, place)) return false;
    setMeetup({ uid, spot: place });
    setMeetupOpen(false);
    push('Meetup spot saved', 'success');
    return true;
  };

  // ── crew pulse (the hero ride) ──
  const pulse = useMemo(
    () => buildPulse(docs, (u) => riderName(byId, u, uid).split(' ')[0], uid),
    [docs, byId, uid],
  );
  useEffect(() => {
    void ensure(pulse.map((p) => p.uid));
  }, [pulse, ensure]);

  const heroState = ride?.status;
  const firstName = (me?.name ?? '').trim().split(/\s+/)[0] || 'rider';
  const waitingForHome = !loaded || (!ride && !error && (!logsLoaded || logOwner !== uid || !crewsLoaded));
  const firstRide = !waitingForHome && !error && !logsError && !crewsError &&
    !homeCrew && rides.length === 0 && logs.length === 0;
  const greeting = firstRide ? `Welcome, ${firstName}.` :
    heroState === 'live' ? 'Ride on.' : heroState === 'finished' ? 'Back safe.' : `${greetingFor(new Date(now))}, ${firstName}.`;
  const myInitials = uid ? riderInitials(byId, uid) : '';

  return (
    <View style={{ flex: 1 }} testID="screen-RideHome">
      {homeFocused ? <StatusBar barStyle="light-content" /> : null}
      <HomeMap ref={homeMap} position={currentPosition} focused={homeFocused} onMapPress={collapseHome} onRetry={refreshPosition} />
      <View pointerEvents="box-none" style={{ position: 'absolute', left: 20, right: 20, top: insets.top + 20 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <View style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Logo size={35} />
            {weather ? <View style={{ flexShrink: 1 }} testID="home-weather"><Text style={{ color: '#fff', fontWeight: '700' }} numberOfLines={1}>{`${Math.round(weather.tempC)}° · ${weather.sky}`}</Text><Text style={{ color: '#eee', fontSize: 11 }} numberOfLines={1}>{`wind ${formatSpeed(weather.windKmh, units)} ${units === 'mi' ? 'mph' : 'km/h'}`}</Text></View> : null}
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <PressableScale onPress={() => navigation.navigate('Safety')} accessibilityRole="button" accessibilityLabel={hasContact ? 'SOS contacts' : 'Set up SOS'} style={{ minHeight: 44, borderRadius: 22, backgroundColor: '#ffb000', paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 5 }}><Icon name="shield" size={18} color="#171310" /><Text style={[type.smStrong, { color: '#171310' }]}>{hasContact ? 'SOS contacts' : 'Set up SOS'}</Text></PressableScale>
            <PressableScale onPress={() => navigation.navigate('Me')} accessibilityRole="button" accessibilityLabel="Me" testID="home-avatar"><Avatar initials={myInitials} me size={44} ring={false} /></PressableScale>
          </View>
        </View>
        {destinations.length > 0 ? <Text style={[type.smStrong, { color: '#fff', alignSelf: 'flex-start', backgroundColor: 'rgba(20,18,17,0.82)', overflow: 'hidden', borderRadius: 18, paddingHorizontal: 12, paddingVertical: 8, marginBottom: 30 }]}>{`${destinations.length} saved ${destinations.length === 1 ? 'destination' : 'destinations'}`}</Text> : null}
      </View>
      <HomeSheet ref={homeSheet}>
      <View style={styles.head}>
        <View style={styles.headText}>
          <Text style={type.label}>{headerLabel(new Date(now))}</Text>
          <Text style={styles.greeting} accessibilityRole="header">{greeting}</Text>
        </View>
        <PressableScale onPress={() => { homeSheet.current?.collapse(); homeMap.current?.recenter(); setLocationVersion((v) => v + 1); }} accessibilityRole="button" accessibilityLabel={currentPlace ? `Current location: ${currentPlace}. Refresh location` : 'Refresh current location'} testID="home-current-location" style={{ maxWidth: '42%', minHeight: 44, flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: 5, borderWidth: 1.5, borderColor: colors.line2, borderRadius: 22, paddingHorizontal: 10 }}>
          <Icon name="pin" size={16} color={colors.ink} />
          <Text style={[type.smStrong, { flexShrink: 1 }]} numberOfLines={1} ellipsizeMode="tail">{currentPlace ? currentPlace.split(',')[0].trim() : 'My location'}</Text>
        </PressableScale>
      </View>

      <RideRequestCard />

      <View style={{ marginTop: 16 }}>
        {waitingForHome ? (
          <Skeleton height={172} radius={28} />
        ) : ride ? (
          <RideHero
            ride={ride}
            now={now}
            uid={uid}
            units={units}
            crew={crew}
            docs={docs}
            log={logs.find((l) => l.ride_id === ride.id) ?? null}
            firstName={firstName}
            onRsvp={onRsvp}
            onGoMeetup={onGoMeetup}
            onRollCall={onRollCall}
            onRejoin={onRejoin}
            onRecap={onRecap}
          />
        ) : error ? (
          <EmptyHero onPlan={() => planFresh()} firstRide={firstRide} error />
        ) : (
          <View testID="hero-empty">
            <Text style={[type.sm, { marginBottom: 8 }]}>{firstRide ? 'Plan your first ride' : 'Nothing planned'}</Text>
            <PressableScale onPress={() => planFresh()} accessibilityRole="button" accessibilityLabel="Plan a ride" testID="empty-plan" style={{ backgroundColor: '#ff4d00', borderRadius: 22, minHeight: 80, flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 16 }}>
              <View style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: '#191614', alignItems: 'center', justifyContent: 'center' }}><Icon name="route" size={23} color="#ff4d00" /></View>
              <View style={{ flex: 1 }}><Text style={[type.h2, { color: '#191614' }]}>Plan a ride</Text><Text style={[type.sm, { color: '#191614' }]}>Pick a route, bring your crew</Text></View>
              <Icon name="chev" size={22} color="#191614" />
            </PressableScale>
          </View>
        )}
      </View>

      {!waitingForHome && !ride ? (
        <>
          {!homeCrew && !crewsError ? (
            <>
              <SectionLabel style={styles.homeSection}>Ride with friends</SectionLabel>
              <View style={styles.crewActions}>
                <Button label="Join with a code" variant="ghost" size="sm" style={styles.crewAction} onPress={() => navigation.navigate('Join')} testID="empty-join" />
                <Button label="Start a crew" variant="soft" size="sm" style={styles.crewAction} onPress={() => setNewCrewOpen(true)} testID="home-start-crew" />
              </View>
            </>
          ) : null}
          {!hasContact || uid ? (
            <>
              <SectionLabel style={styles.homeSection}>Get set up</SectionLabel>
              <List>
                {!hasContact ? <ListItem first icon="shield" title="Add an emergency contact" subtitle="Choose who gets your SOS message" onPress={() => navigation.navigate('Safety')} testID="home-add-contact" /> : null}
                {uid && !meetupSpot ? <ListItem first={hasContact} icon="pin" title="Save a meetup spot" subtitle="Start future rides from here" onPress={() => setMeetupOpen(true)} testID="home-save-meetup" /> : null}
                {meetupSpot ? (
                  <>
                    <ListItem first={hasContact} icon="pin" title={meetupSpot.label} subtitle="Plan from your meetup spot" onPress={() => planFresh(undefined, meetupSpot)} testID="home-use-meetup" />
                    <ListItem title="Change meetup spot" onPress={() => setMeetupOpen(true)} />
                  </>
                ) : null}
              </List>
            </>
          ) : null}
        </>
      ) : null}

      {ride && ride.status !== 'finished' ? (
        <>
          <SectionLabel right={<PressableScale onPress={() => setIntelOpen(true)} hitSlop={{ top: 14, bottom: 14, left: 12, right: 12 }} accessibilityRole="button" accessibilityLabel="View route intel"><Text style={styles.link}>View</Text></PressableScale>}>
            Route intel
          </SectionLabel>
          <PressableScale
            onPress={() => setIntelOpen(true)}
            haptic="select"
            accessibilityRole="button"
            accessibilityLabel={`${intel.title}. ${intel.body}`}
            testID="intel-card"
          >
            <Card>
              <View style={styles.intelRow}>
                <IconWell icon="haz" />
                <View style={styles.intelText}>
                  <Text style={type.h3}>{intel.title}</Text>
                  <Text style={styles.intelBody}>{intel.body}</Text>
                </View>
              </View>
            </Card>
          </PressableScale>
        </>
      ) : null}

      {others.length > 0 ? (
        <>
          <SectionLabel>Also coming up</SectionLabel>
          <List>
            {others.map((r, i) => {
              const st = routeStatsOf(r);
              const sub = [r.start_time_ms ? ticketWhen(r.start_time_ms) : null, st ? formatDistance(st.distance_km, units) : null, `${r.member_ids.length} ${r.member_ids.length === 1 ? 'rider' : 'riders'}`]
                .filter(Boolean)
                .join(' ∙ ');
              return <ListItem key={r.id} first={i === 0} icon="route" title={r.name} subtitle={sub} onPress={() => setInfoRide(r)} testID={`upcoming-${r.id}`} />;
            })}
          </List>
        </>
      ) : null}

      {ride ? (
        <>
          <SectionLabel>Where next?</SectionLabel>
          <HeroButton label="Plan a ride" variant="dark" leadingIcon="plus" onPress={() => planFresh()} testID="plan-a-ride" />
        </>
      ) : null}
      {destinations.length > 0 ? (
        <>
          <SectionLabel style={styles.homeSection} right={<PressableScale onPress={() => navigation.navigate('Log')} accessibilityRole="button" accessibilityLabel="See all rides" testID="home-see-all-rides"><Text style={styles.link}>See all</Text></PressableScale>}>Ride again</SectionLabel>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
            {destinations.slice(0, 3).map((place) => {
              const previous = logs.find((log) => log.destination && log.destination.label.toLowerCase() === place.label.toLowerCase());
              return (
              <PressableScale key={place.short} onPress={() => replan(place)} accessibilityRole="button" accessibilityLabel={`Plan again to ${place.short}`} testID={`chip-${place.short}`} style={{ width: 150, borderRadius: 20, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.card, padding: 14, minHeight: 104, justifyContent: 'flex-end' }}>
                <Svg width="100%" height={28} viewBox="0 0 120 28" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"><Path d="M4 21 C25 -4 40 4 58 16 S89 24 116 5" fill="none" stroke="#ff4d00" strokeWidth={3} strokeLinecap="round" /><Circle cx={116} cy={5} r={3} fill="#171310" /></Svg>
                <Text style={[type.h3, { marginTop: 14 }]} numberOfLines={2}>{place.short}</Text><Text style={type.sm}>{previous ? `${formatDistance(previous.km, units)} ∙ ${formatDuration(previous.duration_s)}` : 'Plan again'}</Text>
              </PressableScale>
              );
            })}
          </ScrollView>
        </>
      ) : null}
      {!waitingForHome && !ride && homeCrew ? (
        <>
          <SectionLabel style={styles.homeSection}>Your crew</SectionLabel>
          <View style={{ backgroundColor: '#1b1816', borderRadius: 20, padding: 14, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <AvatarRow uids={homeCrew.member_ids} myUid={uid} size={32} />
            <View style={{ flex: 1, minWidth: 0 }}><Text style={[type.h3, { color: '#fff' }]} numberOfLines={1}>{homeCrew.name}</Text><Text style={[type.sm, { color: '#c8beb5' }]}>{`${homeCrew.member_ids.length} ${homeCrew.member_ids.length === 1 ? 'rider' : 'riders'}`}</Text></View>
            <Button label="Start" size="sm" onPress={() => planFresh(homeCrew)} accessibilityLabel="Plan with this crew" testID="home-plan-with-crew" />
          </View>
          <Button label="Join another crew" variant="ghost" size="sm" style={styles.secondaryAction} onPress={() => navigation.navigate('Join')} testID="empty-join" />
        </>
      ) : null}
      {!waitingForHome && !ride && latestLog ? (
        <>
          <SectionLabel style={styles.homeSection}>Last ride</SectionLabel>
          <List>
            <ListItem first icon={latestTrack.length > 1 ? undefined : 'log'} title={latestLog.name} subtitle={`${formatDistance(latestLog.km, units)} ∙ ${formatDuration(latestLog.duration_s)}`} right={latestTrack.length > 1 ? <MapSketch points={latestTrack} height={48} pad={16} style={styles.tripThumbnail} /> : undefined} onPress={() => navigation.navigate('Recap', { rideId: latestLog.ride_id })} testID="home-last-ride" />
          </List>
        </>
      ) : null}
      {pulse.length > 0 ? (
        <>
          <SectionLabel>Crew pulse</SectionLabel>
          <View style={styles.pulse} testID="crew-pulse">
            {pulse.map((p) => (
              <View key={p.key} style={styles.pulseRow}>
                <Avatar size={28} initials={riderInitials(byId, p.uid)} color={colorForUid(p.uid)} />
                <Text style={styles.pulseText} numberOfLines={2}>{p.text}</Text>
                <Text style={styles.pulseWhen}>{agoLabel(p.at, now)}</Text>
              </View>
            ))}
          </View>
        </>
      ) : null}

      </HomeSheet>
      <IntelSheet
        visible={intelOpen}
        onClose={() => setIntelOpen(false)}
        clusters={clusters}
        path={ride ? (rideStats?.path ?? planPointsOf(ride)) : []}
        safety={rideStats?.safety_score ?? null}
        now={now}
      />
      <RideInfoSheet visible={infoRide != null} onClose={() => setInfoRide(null)} ride={infoRide} onOpenRide={onOpenRide} />
      <NewCrewSheet visible={newCrewOpen} onClose={() => setNewCrewOpen(false)} onCreated={(crewId) => navigation.navigate('Crew', { crewId })} />
      <MeetupSpotSheet visible={meetupOpen} onClose={() => setMeetupOpen(false)} onSave={saveMeetup} />
    </View>
  );
}
