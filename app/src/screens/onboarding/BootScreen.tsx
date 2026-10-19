/**
 * Boot — the first thing the app mounts: waits for Firebase to report the session, then opens the brand plate.
 * The plate plays on every launch and decides where the rider lands once it is done (see SplashScreen), so there
 * is no flash of the wrong screen and no path that skips it.
 */
import React, { useEffect } from 'react';
import { View } from 'react-native';
import { CommonActions } from '@react-navigation/native';
import Logo from '../../components/Logo';
import { useSessionStore } from '../../store/sessionStore';
import { useTheme } from '../../theme/ThemeProvider';

export default function BootScreen({ navigation }: { navigation: { dispatch: (a: any) => void } }) {
  const { colors } = useTheme();
  const authKnown = useSessionStore((s) => s.authKnown);

  useEffect(() => {
    if (!authKnown) return;
    navigation.dispatch(CommonActions.reset({ index: 0, routes: [{ name: 'Splash' }] }));
  }, [authKnown, navigation]);

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center' }} testID="screen-Boot">
      <Logo size={140} />
    </View>
  );
}
