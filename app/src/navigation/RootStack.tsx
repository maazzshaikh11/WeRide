/**
 * RootStack — Ember prototype flow.
 * Splash → Onboard → Auth → Permissions → MainTabs (Home/Groups/History/
 * Profile). Stack pushes: GroupDetail, Crew, Plan, Live (track/nav fork),
 * SosActive (SOS countdown done), Summary, Alerts (bell only), RideDetail,
 * Family, Settings.
 */
import React from 'react';
import { createStackNavigator } from '@react-navigation/stack';

import SplashScreen from '../screens/ember/SplashScreen';
import OnboardScreen from '../screens/ember/OnboardScreen';
import AuthScreen from '../screens/ember/AuthScreen';
import PermissionsScreen from '../screens/ember/PermissionsScreen';
import MainTabNavigator from './MainTabNavigator';
import GroupDetailScreen from '../screens/ember/GroupDetailScreen';
import CrewScreen from '../screens/ember/CrewScreen';
import PlanScreen from '../screens/ember/PlanScreen';
import MapScreen from '../screens/map/MapScreen';
import SosActiveScreen from '../screens/ember/SosActiveScreen';
import SummaryScreen from '../screens/ember/SummaryScreen';
import AlertsScreen from '../screens/AlertsScreen';
import RideDetailScreen from '../screens/ember/RideDetailScreen';
import FamilyScreen from '../screens/FamilyScreen';
import SettingsScreen from '../screens/ember/SettingsScreen';

export type RootStackParamList = {
  Splash: undefined;
  Onboard: undefined;
  Auth: undefined;
  Permissions: undefined;
  MainTabs: undefined;
  Home: undefined;
  GroupDetail: { groupId: string };
  Crew: { groupId: string };
  Plan: { groupId?: string };
  Live: { groupId: string; mode?: 'track' | 'nav' };
  SosActive: { groupId: string; sosId?: string };
  Summary: { groupId?: string };
  Alerts: undefined;
  RideDetail: undefined;
  History: undefined;
  Profile: undefined;
  Family: undefined;
  Settings: undefined;
};

const Stack = createStackNavigator<RootStackParamList>();

export function RootStack() {
  return (
    <Stack.Navigator
      initialRouteName="Splash"
      screenOptions={{
        headerShown: false,
        cardStyle: { backgroundColor: '#0A0E14' },
      }}
    >
      <Stack.Screen name="Splash" component={SplashScreen} />
      <Stack.Screen name="Onboard" component={OnboardScreen} />
      <Stack.Screen name="Auth" component={AuthScreen} />
      <Stack.Screen name="Permissions" component={PermissionsScreen} />
      <Stack.Screen name="MainTabs" component={MainTabNavigator} />
      <Stack.Screen name="GroupDetail" component={GroupDetailScreen} />
      <Stack.Screen name="Crew" component={CrewScreen} />
      <Stack.Screen name="Plan" component={PlanScreen} />
      <Stack.Screen name="Live" component={MapScreen} />
      <Stack.Screen name="SosActive" component={SosActiveScreen} />
      <Stack.Screen name="Summary" component={SummaryScreen} />
      <Stack.Screen name="Alerts" component={AlertsScreen} />
      <Stack.Screen name="RideDetail" component={RideDetailScreen} />
      <Stack.Screen name="Family" component={FamilyScreen} />
      <Stack.Screen name="Settings" component={SettingsScreen} />
    </Stack.Navigator>
  );
}
