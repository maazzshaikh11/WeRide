/**
 * Me — the Account tab (docs/DEMO_PARITY_SPEC.md §3 'Me').
 * Rider plate from the real profile; rows with real subtitles (contacts, crash detection, road theme, glove mode,
 * OS permission status) and Sign out.
 */
import React, { useCallback, useState } from 'react';
import { Text, View } from 'react-native';
import { Button, Icon, List, ListItem, Screen, SectionLabel, Sheet as BottomSheet, Toggle } from '../../ui';
import { useTheme } from '../../theme/ThemeProvider';
import { usePrefsStore } from '../../store/prefsStore';
import { useProfileStore } from '../../store/profileStore';
import { useToastStore } from '../../store/toastStore';
import { signOut } from '../../services/authService';
import { navigationRef, resetRoot } from '../../navigation/navigationRef';
import FamilySheet from '../../sheets/FamilySheet';
import VoicePrefsSheet from '../../sheets/VoicePrefsSheet';
import PermsSheet from '../../sheets/PermsSheet';
import RiderPlate from './parts/RiderPlate';
import usePermissionStatuses from './parts/usePermissionStatuses';
import { APP_VERSION } from './parts/appVersion';
import { useRideLogsStore } from '../../store/rideLogsStore';
import { useCrewsStore } from '../../store/crewsStore';
import { logTotals } from '../../utils/logStats';
import { formatDistance } from '../../utils/units';
import type { NavLike } from './parts/SubScreen';

const ROAD_LABEL = { night: 'Night', day: 'Day', auto: 'Sunset auto' } as const;

export function contactsSubtitle(count: number, crash: boolean): string {
  return `${count} ${count === 1 ? 'contact' : 'contacts'} ∙ crash detection ${crash ? 'on' : 'off'}`;
}

type Sheet = 'family' | 'voice' | 'perms' | null;

export default function MeScreen({ navigation }: { navigation?: NavLike }) {
  const { colors, type } = useTheme();
  const me = useProfileStore((s) => s.me);
  const prefs = usePrefsStore((s) => s.prefs);
  const contacts = usePrefsStore((s) => s.contacts);
  const setPref = usePrefsStore((s) => s.setPref);
  const logs = useRideLogsStore((s) => s.logs);
  const crews = useCrewsStore((s) => s.crews);
  const totals = logTotals(logs);
  const push = useToastStore((s) => s.push);
  const [sheet, setSheet] = useState<Sheet>(null);
  const [confirmingSignOut, setConfirmingSignOut] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const { statuses, loaded, refresh } = usePermissionStatuses(true);

  const go = (name: string, params?: object) => navigation?.navigate?.(name, params);
  const closeSheet = useCallback(() => {
    setSheet(null);
    refresh();
  }, [refresh]);

  /** Reset the root stack (works from a tab: the root navigation ref, else the screen's own navigation). */
  const resetTo = (name: 'Promise' | 'Splash') => {
    if (navigationRef.isReady()) resetRoot(name);
    else navigation?.reset?.({ index: 0, routes: [{ name }] });
  };

  const logOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await signOut();
    } catch (e) {
      // eslint-disable-next-line no-console
      console.warn('[MeScreen] sign out failed:', e);
      setSigningOut(false);
      setConfirmingSignOut(false);
      push('Could not sign out. Check your connection and try again.', 'error');
      return;
    }
    setConfirmingSignOut(false);
    resetTo('Splash');
    push('Signed out', 'success');
  };

  const permsOk = statuses.location === 'granted' && statuses.notifications === 'granted';
  const permsSub = !loaded ? 'Checking…' : permsOk ? 'All set' : 'Needs attention';
  const detail = me?.bike || undefined;

  return (
    <Screen
      tabs
      testID="screen-Me"
      sheets={
        <>
          <FamilySheet visible={sheet === 'family'} onClose={closeSheet} />
          <VoicePrefsSheet visible={sheet === 'voice'} onClose={closeSheet} />
          <PermsSheet visible={sheet === 'perms'} onClose={closeSheet} onChanged={refresh} />
          <BottomSheet visible={confirmingSignOut} onClose={() => { if (!signingOut) setConfirmingSignOut(false); }} testID="sheet-signout" accessibilityLabel="Sign out confirmation">
            <Text style={type.h2} accessibilityRole="header">Sign out?</Text>
            <Text style={[type.body, { marginTop: 8, color: colors.ink2 }]}>You’ll need to sign in again after this.</Text>
            <View style={{ marginTop: 24, gap: 10 }}>
              <Button label="Stay signed in" variant="dark" onPress={() => setConfirmingSignOut(false)} disabled={signingOut} testID="signout-stay" />
              <Button label="Sign out" accessibilityLabel="Confirm sign out" variant="ghost" onPress={() => void logOut()} loading={signingOut} testID="signout-confirm" />
            </View>
          </BottomSheet>
        </>
      }
    >
      <Text style={type.label}>ACCOUNT</Text>
      <Text style={[type.h1, { marginTop: 8 }]} accessibilityRole="header">Me</Text>
      <View style={{ marginTop: 24 }}>
        <RiderPlate name={me?.name ?? 'Rider'} detail={detail} ridingStyle={me?.style} onScan={() => go('Join', { scan: true })} stats={[`${totals.rides} rides`, formatDistance(totals.km, prefs.units), `${crews.length} crews`]} />
      </View>

      <View style={{ marginTop: 16, backgroundColor: '#ffb000', borderRadius: 20, padding: 16, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Icon name="shield" size={26} color="#171310" />
        <View style={{ flex: 1 }}><Text style={[type.h3, { color: '#171310' }]}>SOS & emergency</Text><Text style={[type.sm, { color: '#171310' }]}>{contactsSubtitle(contacts.length, prefs.crash)}</Text></View>
        <Button label="Manage" accessibilityLabel="SOS & emergency" variant="dark" size="sm" onPress={() => go('Safety')} testID="me-safety" />
      </View>
      <SectionLabel>Ride settings</SectionLabel>
      <List>
        <ListItem first icon="haz" title="Crash detection" subtitle="Alerts your contact after a hard stop" right={<View style={{ width: 62, alignItems: 'center' }}><Toggle value={prefs.crash} onChange={(v) => void setPref('crash', v)} accessibilityLabel="Crash detection" /></View>} />
        <ListItem icon="signal" title="Glove mode" subtitle="Larger buttons while riding" right={<View style={{ width: 62, alignItems: 'center', transform: [{ translateX: 14 }] }}><Toggle value={prefs.glove} onChange={(v) => void setPref('glove', v)} accessibilityLabel="Glove mode" /></View>} />
        <ListItem icon="mic" title="Voice & signals" subtitle="Push-to-talk, crew signals" onPress={() => setSheet('voice')} testID="me-voice" />
        <ListItem icon="eye" title="Family sharing" subtitle="Send family where you are right now" onPress={() => setSheet('family')} testID="me-family" />
        <ListItem icon="map" title="Road screen & controls" subtitle={`${ROAD_LABEL[prefs.road]} theme ∙ glove mode ${prefs.glove ? 'on' : 'off'}`} onPress={() => go('Display')} testID="me-display" />
      </List>

      <SectionLabel>Privacy</SectionLabel>
      <List>
        <ListItem first icon="lock" title="Privacy & learning" subtitle="Learning and who sees your position" onPress={() => go('Privacy')} testID="me-privacy" />
        <ListItem icon="bell" title="Permissions" subtitle={permsSub} onPress={() => setSheet('perms')} testID="me-perms" />
      </List>

      <SectionLabel>Account</SectionLabel>
      <List>
        <ListItem first icon="log" title="Diagnostics" subtitle="Flags, errors, last ride" onPress={() => go('Diagnostics')} testID="me-diagnostics" />
        <ListItem icon="back" title="Sign out" titleColor={colors.bad} onPress={() => setConfirmingSignOut(true)} testID="me-signout" accessibilityLabel="Sign out" />
      </List>

      <Text style={[type.sm, { marginTop: 24, textAlign: 'center' }]} testID="me-footer">
        {APP_VERSION ? `WeRide ${APP_VERSION}` : 'WeRide'}
      </Text>
    </Screen>
  );
}
