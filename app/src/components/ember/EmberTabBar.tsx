/**
 * EmberTabBar — Ember 4-tab bar (prototype .tabbar).
 * Home / Groups / History / Profile ONLY. Alerts live behind the header
 * bell icon — there is intentionally no alerts tab.
 */
import React from 'react';
import { View, Text, Pressable, StyleSheet, StyleProp, ViewStyle } from 'react-native';
import { EmberColors, EmberFonts } from '../../theme/ember';

export type EmberTab = 'home' | 'groups' | 'history' | 'profile';

interface Props {
  active: EmberTab;
  onTab: (tab: EmberTab) => void;
  style?: StyleProp<ViewStyle>;
}

const TABS: { id: EmberTab; label: string; icon: string }[] = [
  { id: 'home', label: 'HOME', icon: '⌂' },
  { id: 'groups', label: 'GROUPS', icon: '⚇' },
  { id: 'history', label: 'HISTORY', icon: '↻' },
  { id: 'profile', label: 'PROFILE', icon: '○' },
];

export default function EmberTabBar({ active, onTab, style }: Props) {
  return (
    <View style={[styles.tabbar, style]}>
      {TABS.map((tab) => {
        const on = tab.id === active;
        return (
          <Pressable
            key={tab.id}
            onPress={() => onTab(tab.id)}
            accessibilityLabel={`Go to ${tab.label}`}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            style={styles.tab}
          >
            <Text style={[styles.icon, { color: on ? EmberColors.ember : EmberColors.t3 }]}>
              {tab.icon}
            </Text>
            <Text style={[styles.label, { color: on ? EmberColors.ember : EmberColors.t3 }]}>
              {tab.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  tabbar: {
    flexDirection: 'row',
    backgroundColor: EmberColors.bg1,
    borderTopWidth: 1,
    borderTopColor: EmberColors.hair,
    paddingHorizontal: 10,
    paddingTop: 8,
    paddingBottom: 22,
  },
  tab: {
    flex: 1,
    alignItems: 'center',
    gap: 3,
    paddingVertical: 7,
    borderRadius: 12,
  },
  icon: {
    fontSize: 23,
    lineHeight: 26,
  },
  label: {
    fontFamily: EmberFonts.mono,
    fontSize: 9,
    letterSpacing: 1.1,
    fontWeight: '500',
  },
});
