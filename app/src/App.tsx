import React, { useEffect } from 'react';
import { StatusBar } from 'react-native';
import { DarkTheme, DefaultTheme, NavigationContainer } from '@react-navigation/native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import RootNavigator from './navigation/RootNavigator';
import SessionBootstrap from './navigation/SessionBootstrap';
import RideLifecycleBridge from './navigation/RideLifecycleBridge';
import GlobalToasts from './navigation/GlobalToasts';
import { navigationRef } from './navigation/navigationRef';
import OverlayHost from './overlays/OverlayHost';
import SosListener from './overlays/SosListener';
import CrashWatcher from './overlays/CrashWatcher';
import { ThemeProvider, useTheme } from './theme/ThemeProvider';
import { initFirebase } from './services/firebaseService';
import { initStorage } from './services/localStorage';
import { useAppStore } from './store/appStore';
import { useSessionStore } from './store/sessionStore';
import { startSyncWorker } from '@hazard/crdt/syncWorker';
import { queuePeek, SOS_QUEUE } from '@hazard/crdt/localQueue';
import { pendingSosGroups } from './services/pendingSosSync';

/**
 * Starts the hazard/SOS sync worker for the active group and runs one
 * cold-start sync pass (queued reports/SOS from a previous session).
 * Re-starts when the active group changes; stops on unmount/group switch.
 */
function SyncBootstrap() {
  const groupId = useAppStore((s) => s.groupId);
  const uid = useSessionStore((s) => s.uid);

  useEffect(() => {
    if (!uid) return;
    // Active ride state is in memory and can be lost on process restart. Recover
    // this rider's queued SOS groups without sending another account's queue.
    const groups = pendingSosGroups(queuePeek(SOS_QUEUE), uid, groupId);
    const stops = groups.map((id) => startSyncWorker(id, undefined, true));
    return () => stops.forEach((stop) => stop());
  }, [groupId, uid]);

  return null;
}

/** Navigation + status bar follow the resolved theme (background flashes would show the wrong colour). */
function ThemedNavigation({ children }: { children: React.ReactNode }) {
  const { colors, scheme } = useTheme();
  const base = scheme === 'dark' ? DarkTheme : DefaultTheme;
  const navTheme = {
    ...base,
    colors: { ...base.colors, background: colors.bg, card: colors.bg, text: colors.ink, border: colors.line, primary: colors.pri },
  };
  return (
    <NavigationContainer ref={navigationRef} theme={navTheme}>
      <StatusBar translucent barStyle={scheme === 'dark' ? 'light-content' : 'dark-content'} backgroundColor="transparent" />
      {children}
    </NavigationContainer>
  );
}

export default function App() {
  useEffect(() => {
    (async () => {
      await initStorage(); // open MMKV instances (CRDT queue, hazard queue, FL data)
      await initFirebase(); // firebase + FCM permission
    })();
  }, []);

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
    <SafeAreaProvider>
      <ThemeProvider>
        <ThemedNavigation>
          <SessionBootstrap />
          <SyncBootstrap />
          <RootNavigator />
          <RideLifecycleBridge />
          <SosListener />
          <CrashWatcher />
          <OverlayHost />
          <GlobalToasts />
        </ThemedNavigation>
      </ThemeProvider>
    </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
