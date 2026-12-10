/**
 * GarageTabBar — the demo's four-tab bar (Ride ∙ Crews ∙ Log ∙ Me), shown on the Garage screens only.
 * Icon in a 52×32 well over an uppercase label; the selected well fills with the accent. The bar spans the screen
 * and its tabs sit in a centred column of at most 560 pt on tablets. Kept apart from GarageTabs so it can be rendered
 * (screenshot harness, tests) without importing the four screens.
 */
import React, { useEffect, useRef, useState } from 'react';
import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { CommonActions } from '@react-navigation/native';
import { View, Animated, Text } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GARAGE_COLUMN } from '../theme/responsive';
import { CAP } from '../theme/textPolicy';
import { useStyles, useTheme } from '../theme/ThemeProvider';
import { PressableScale, Motion, useReducedMotion, haptic, Icon, IconName, TAB_BAR_HEIGHT } from '../ui';
import { useSheetStore } from '../store/sheetStore';
import type { GarageTabParamList } from './types';

export { TAB_BAR_HEIGHT } from '../ui';

/** Label + icon of each tab (the screens themselves are wired in GarageTabs). */
export const GARAGE_TAB_META = [
  { name: 'Ride', label: 'Ride', icon: 'route' },
  { name: 'Crews', label: 'Crews', icon: 'crews' },
  { name: 'Log', label: 'Log', icon: 'log' },
  { name: 'Me', label: 'Me', icon: 'me' },
] as const satisfies readonly { name: keyof GarageTabParamList; label: string; icon: IconName }[];

function TabItem({ label, icon, focused }: { label: string; icon: IconName; focused: boolean }) {
  const { colors, type } = useTheme();
  const styles = useStyles(() => ({
    wrap: { alignItems: 'center', gap: 3 },
    well: { width: 72, height: 32, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  }));
  return (
    <View style={styles.wrap}>
      <View style={styles.well}>
        <Icon name={icon} size={22} color={focused ? colors.priInk : colors.ink3} />
      </View>
      <Text style={[type.tab, { color: focused ? colors.ink : colors.ink3 }]} numberOfLines={1} maxFontSizeMultiplier={CAP.fixed}>{label.toUpperCase()}</Text>
    </View>
  );
}

export function GarageTabBar({ state, descriptors, navigation }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  const { colors, scheme } = useTheme();
  const reduced = useReducedMotion();
  const activeIndex = useRef(new Animated.Value(state.index)).current;
  const [rowWidth, setRowWidth] = useState(0);
  useEffect(() => {
    if (reduced) {
      activeIndex.setValue(state.index);
      return;
    }
    const animation = Animated.timing(activeIndex, { toValue: state.index, duration: Motion.navigation.tabMs, easing: Motion.navigation.easing, useNativeDriver: true, isInteraction: false });
    animation.start();
    return () => animation.stop();
  }, [activeIndex, reduced, state.index]);
  // Sheets render inside their screen; this bar floats above the screens, so it
  // would cover them. Step aside while any sheet is on screen.
  const sheetOpen = useSheetStore((st) => st.open > 0);
  const styles = useStyles(() => ({
    // Floating overlay (demo .tabbar): pinned to the bottom, content scrolls behind it.
    bar: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingTop: 4, alignItems: 'center' },
    row: { flexDirection: 'row', width: '92%', maxWidth: GARAGE_COLUMN, paddingHorizontal: 4, paddingTop: 4, height: 56, borderRadius: 28, borderWidth: 1, overflow: 'hidden' },
    tab: { flex: 1, minWidth: 44, alignItems: 'center', justifyContent: 'flex-start' },
  }));
  const height = TAB_BAR_HEIGHT + insets.bottom;
  const slotWidth = Math.max(0, (rowWidth - 8) / Math.max(state.routes.length, 1));
  const indicatorWidth = Math.min(72, slotWidth);
  if (sheetOpen) return null;
  return (
    <View testID="garage-tab-bar" pointerEvents="box-none" style={[styles.bar, { height, paddingBottom: insets.bottom }]}>
      <View testID="garage-tab-capsule" onLayout={(event) => setRowWidth(event.nativeEvent.layout.width)} style={[styles.row, { backgroundColor: scheme === 'dark' ? 'rgba(28, 25, 23, 0.78)' : 'rgba(250, 247, 241, 0.78)', borderColor: colors.line }]}>
        {rowWidth > 0 ? <Animated.View pointerEvents="none" testID="tab-active-well" style={{ position: 'absolute', top: 4, left: 4 + (slotWidth - indicatorWidth) / 2, width: indicatorWidth, height: 32, borderRadius: 16, backgroundColor: colors.pri, transform: [{ translateX: Animated.multiply(activeIndex, slotWidth) }] }} /> : null}
        {state.routes.map((route, index) => {
          const { options } = descriptors[route.key];
          const focused = state.index === index;
          const def = GARAGE_TAB_META.find((t) => t.name === route.name);
          const label = def?.label ?? route.name;
          const onPress = () => {
            const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
            if (!focused && !event.defaultPrevented) {
              haptic('select');
              navigation.dispatch({ ...CommonActions.navigate({ name: route.name, merge: true }), target: state.key });
            }
          };
          return (
            <PressableScale
              key={route.key}
              onPress={onPress}
              haptic={false}
              scaleTo={Motion.scale.control}
              accessibilityRole="tab"
              accessibilityLabel={options.tabBarAccessibilityLabel ?? `${label} tab`}
              accessibilityState={{ selected: focused }}
              style={styles.tab}
            >
              <TabItem label={label} icon={def?.icon ?? 'route'} focused={focused} />
            </PressableScale>
          );
        })}
      </View>
    </View>
  );
}
