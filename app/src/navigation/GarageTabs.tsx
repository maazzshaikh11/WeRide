/**
 * GarageTabs — the four Garage tabs (Ride ∙ Crews ∙ Log ∙ Me) with the custom tab bar (GarageTabBar.tsx).
 */
import React, { useLayoutEffect, useRef } from 'react';
import { Animated } from 'react-native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { useIsFocused } from '@react-navigation/native';

import RideHomeScreen from '../screens/garage/RideHomeScreen';
import CrewsScreen from '../screens/garage/CrewsScreen';
import LogScreen from '../screens/garage/LogScreen';
import MeScreen from '../screens/garage/MeScreen';
import { GARAGE_TAB_META, GarageTabBar } from './GarageTabBar';
import type { GarageTabParamList } from './types';
import { Motion, useReducedMotion } from '../ui/motion';

export { GarageTabBar, TAB_BAR_HEIGHT } from './GarageTabBar';

const Tab = createBottomTabNavigator<GarageTabParamList>();

const COMPONENTS: Record<keyof GarageTabParamList, React.ComponentType<any>> = { Ride: RideHomeScreen, Crews: CrewsScreen, Log: LogScreen, Me: MeScreen };

function fadeTab(Screen: React.ComponentType<any>, initialTab: boolean) {
  return function GaragePage(props: any) {
    const focused = useIsFocused();
    const reduced = useReducedMotion();
    const opacity = useRef(new Animated.Value(1)).current;
    const first = useRef(initialTab);
    useLayoutEffect(() => {
      if (!focused || reduced || first.current) {
        first.current = false;
        opacity.setValue(1);
        return undefined;
      }
      opacity.setValue(0.85);
      const animation = Animated.timing(opacity, {
        toValue: 1,
        duration: Motion.navigation.tabMs,
        easing: Motion.navigation.easing,
        useNativeDriver: true,
        isInteraction: false,
      });
      animation.start();
      return () => animation.stop();
    }, [focused, opacity, reduced]);
    return <Animated.View style={{ flex: 1, opacity }}><Screen {...props} /></Animated.View>;
  };
}

export const GARAGE_TABS = GARAGE_TAB_META.map((m) => ({
  ...m,
  component: fadeTab(COMPONENTS[m.name], m.name === 'Ride'),
}));

export default function GarageTabs() {
  return (
    <Tab.Navigator tabBar={(props) => <GarageTabBar {...props} />} screenOptions={{ headerShown: false }}>
      {GARAGE_TABS.map((tab) => (
        <Tab.Screen key={tab.name} name={tab.name} component={tab.component as React.ComponentType<any>} options={{ tabBarAccessibilityLabel: `${tab.label} tab` }} />
      ))}
    </Tab.Navigator>
  );
}
