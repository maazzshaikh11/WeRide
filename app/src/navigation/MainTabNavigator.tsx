/**
 * MainTabNavigator — Ember 4-tab navigator (prototype flow map).
 * Home / Groups / History / Profile rendered through EmberTabBar.
 * Alerts live behind the header bell icon — there is no alerts tab.
 * Voice + Stops live as sheets on the Live screen, not tabs.
 */
import React from 'react';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';

import HomeScreen from '../screens/ember/HomeScreen';
import GroupListScreen from '../screens/GroupListScreen';
import HistoryScreen from '../screens/HistoryScreen';
import ProfileScreen from '../screens/ember/ProfileScreen';
import EmberTabBar, { EmberTab } from '../components/ember/EmberTabBar';

export type MainTabParamList = {
  Home: undefined;
  Groups: undefined;
  History: undefined;
  Profile: undefined;
};

const Tab = createBottomTabNavigator<MainTabParamList>();

const ROUTE_TO_TAB: Record<keyof MainTabParamList, EmberTab> = {
  Home: 'home',
  Groups: 'groups',
  History: 'history',
  Profile: 'profile',
};

const TAB_TO_ROUTE: Record<EmberTab, keyof MainTabParamList> = {
  home: 'Home',
  groups: 'Groups',
  history: 'History',
  profile: 'Profile',
};

export const TAB_ORDER: (keyof MainTabParamList)[] = ['Home', 'Groups', 'History', 'Profile'];

export default function MainTabNavigator() {
  return (
    <Tab.Navigator
      initialRouteName="Home"
      screenOptions={{ headerShown: false }}
      tabBar={({ state, navigation }) => (
        <EmberTabBar
          active={ROUTE_TO_TAB[state.routes[state.index].name as keyof MainTabParamList]}
          onTab={(tab) => navigation.navigate(TAB_TO_ROUTE[tab])}
        />
      )}
    >
      <Tab.Screen name="Home" component={HomeScreen} />
      <Tab.Screen name="Groups" component={GroupListScreen} />
      <Tab.Screen name="History" component={HistoryScreen} />
      <Tab.Screen name="Profile" component={ProfileScreen} />
    </Tab.Navigator>
  );
}
