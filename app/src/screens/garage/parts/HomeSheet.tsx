import React, { forwardRef, useCallback, useImperativeHandle, useRef, useState } from 'react';
import { Animated, PanResponder, Pressable, ScrollView, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../../theme/ThemeProvider';

export interface HomeSheetHandle { collapse: () => void }

/** Three-position panel over the Home map. Only the handle claims drag gestures. */
const HomeSheet = forwardRef<HomeSheetHandle, { children: React.ReactNode }>(function HomeSheet({ children }, ref) {
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const top = Math.max(insets.top + 50, 78);
  const fullHeight = Math.max(320, height - top);
  const offsets = [0, Math.max(0, height * 0.36 - top), Math.max(0, height * 0.64 - top)];
  const offsetsRef = useRef(offsets);
  offsetsRef.current = offsets;
  const current = useRef(1);
  const [index, setIndex] = useState(1);
  const y = useRef(new Animated.Value(offsets[1])).current;
  const base = useRef(offsets[1]);
  const settle = useCallback((next: number) => {
    current.current = next;
    setIndex(next);
    Animated.timing(y, { toValue: offsetsRef.current[next], duration: 250, useNativeDriver: true }).start();
  }, [y]);
  useImperativeHandle(ref, () => ({ collapse: () => settle(2) }), [settle]);
  const pan = useRef(PanResponder.create({
    onMoveShouldSetPanResponder: (_event, gesture) => Math.abs(gesture.dy) > 5 && Math.abs(gesture.dy) > Math.abs(gesture.dx),
    onPanResponderGrant: () => { base.current = offsetsRef.current[current.current]; y.stopAnimation((value) => { base.current = value; }); },
    onPanResponderMove: (_event, gesture) => y.setValue(Math.max(0, Math.min(offsetsRef.current[2], base.current + gesture.dy))),
    onPanResponderRelease: (_event, gesture) => {
      const ds = offsetsRef.current;
      const projected = Math.max(0, Math.min(ds[2], base.current + gesture.dy + gesture.vy * 90));
      const target = ds.reduce((best, value, i) => Math.abs(value - projected) < Math.abs(ds[best] - projected) ? i : best, 0);
      settle(target);
    },
    onPanResponderTerminate: () => settle(current.current),
  })).current;
  return (
    <Animated.View testID="home-sheet" style={{ position: 'absolute', top, left: 0, right: 0, height: fullHeight, borderTopLeftRadius: 28, borderTopRightRadius: 28, backgroundColor: colors.bg, transform: [{ translateY: y }] }}>
      <View {...pan.panHandlers}>
        <Pressable testID="home-sheet-handle" accessibilityRole="button" accessibilityLabel="Expand or collapse home panel" onPress={() => settle(index === 0 ? 2 : 0)} style={{ height: 34, alignItems: 'center', justifyContent: 'center' }}>
          <View style={{ height: 5, width: 40, borderRadius: 3, backgroundColor: colors.line2 }} />
        </Pressable>
      </View>
      <ScrollView showsVerticalScrollIndicator={false} bounces={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 100 + insets.bottom, alignItems: 'center' }}>
        <View style={{ width: '100%', maxWidth: 560 }}>{children}</View>
      </ScrollView>
    </Animated.View>
  );
});
export default HomeSheet;
