/**
 * Sheet — demo.html bottom sheet (.sheet): 30 px top radius, grab handle, 20 px
 * gutters, over a scrim. Slides up on the native driver; tapping the scrim or
 * the grab handle closes it. Rendered in place (absolute) so it sits inside the
 * screen that owns it. Stays mounted during the close animation.
 *
 * `halfHeight` (RouteSheet): opens at HALF the screen height — never full — and
 * the grab handle becomes a drag affordance: drag up to expand (88%), drag down
 * to collapse back to half, drag down further (or flick) to close. A chevron on
 * the handle shows the drag direction. Other sheets keep the plain behaviour.
 */
import React, { useContext, useEffect, useRef, useState } from 'react';
import { Animated, BackHandler, KeyboardAvoidingView, PanResponder, Platform, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import { GARAGE_COLUMN, useResponsive } from '../theme/responsive';
import { useStyles } from '../theme/ThemeProvider';
import { Motion, useReducedMotion } from './motion';
import Icon from './Icon';
import { useSheetStore } from '../store/sheetStore';

export interface SheetProps {
  visible: boolean;
  onClose: () => void;
  children: React.ReactNode;
  testID?: string;
  accessibilityLabel?: string;
  /** Open at half the screen height with drag up/down on the grab handle. */
  halfHeight?: boolean;
}

export default function Sheet({ visible, onClose, children, testID, accessibilityLabel, halfHeight = false }: SheetProps) {
  // Context (not the hook): works without a SafeAreaProvider, e.g. in isolated tests.
  const insets = useContext(SafeAreaInsetsContext);
  const { height } = useWindowDimensions();
  const { isTablet, gutter } = useResponsive();
  const reduced = useReducedMotion();
  const t = useRef(new Animated.Value(visible ? 1 : 0)).current;
  const [mounted, setMounted] = useState(visible);
  const alive = useRef(true);
  // Half-height mode: 0 = half of the screen, 1 = full (88%). `dragY` follows the
  // finger while dragging; both are plain JS-driven values so they can compose
  // with the slide animation on a single card node.
  const [expanded, setExpanded] = useState(false);
  const expandedRef = useRef(false);
  const grow = useRef(new Animated.Value(0)).current;
  const dragY = useRef(new Animated.Value(0)).current;
  const dragEnabled = useRef(false);
  dragEnabled.current = halfHeight && visible;
  const fullH = Math.round(height * 0.88);
  const halfH = Math.round(height * 0.5);
  const dragRef = useRef({ halfHeight, onClose, halfH, reduced });
  dragRef.current = { halfHeight, onClose, halfH, reduced };
  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponder: (_e, g) =>
        dragRef.current.halfHeight && Math.abs(g.dy) > 6 && Math.abs(g.dy) > Math.abs(g.dx),
      onPanResponderMove: (_e, g) => dragY.setValue(g.dy),
      onPanResponderTerminate: () => dragY.setValue(0),
      onPanResponderRelease: (_e, g) => {
        if (!dragEnabled.current) return;
        const { onClose: close, halfH: dragHalf, halfHeight: enabled, reduced: reduce } = dragRef.current;
        dragY.setValue(0);
        if (!enabled) return;
        const dy = g.dy;
        const vy = g.vy;
        const wasExpanded = expandedRef.current;
        if (!wasExpanded && (dy < -(dragHalf * 0.18) || vy < -0.7)) {
          expandedRef.current = true;
          setExpanded(true);
          Animated.timing(grow, { toValue: 1, duration: reduce ? 0 : Motion.sheet.settleMs, easing: Motion.navigation.easing, useNativeDriver: false }).start();
        } else if (wasExpanded && (dy > dragHalf * 0.18 || vy > 0.7)) {
          expandedRef.current = false;
          setExpanded(false);
          Animated.timing(grow, { toValue: 0, duration: reduce ? 0 : Motion.sheet.settleMs, easing: Motion.navigation.easing, useNativeDriver: false }).start();
        } else if (dy > dragHalf * 0.35 || vy > 1.1) {
          close();
        }
      },
    }),
  ).current;
  const s = useStyles(({ colors }) => ({
    root: { ...StyleSheet.absoluteFillObject, zIndex: 120 },
    scrim: { ...StyleSheet.absoluteFillObject, backgroundColor: colors.scrim },
    sheet: {
      backgroundColor: colors.bg, borderTopLeftRadius: 30, borderTopRightRadius: 30,
      paddingTop: 12, maxHeight: '88%',
      borderTopWidth: 1.5, borderLeftWidth: 1.5, borderRightWidth: 1.5, borderColor: colors.line,
    },
    // Tablets: a centred card (<= 560 pt) instead of a full-width sheet.
    card: { alignSelf: 'center', width: '100%', maxWidth: GARAGE_COLUMN, borderRadius: 30, borderWidth: 1.5, marginBottom: 24 },
    grabHit: { height: 29, alignItems: 'center', justifyContent: 'flex-start' },
    grab: { width: 44, height: 5, borderRadius: 3, backgroundColor: colors.line2 },
  }));

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  // Tell the floating Garage tab bar to get out of the way while this sheet
  // (or another one) is on screen — it draws over the sheet otherwise.
  const mark = useSheetStore((st) => st.mark);
  useEffect(() => {
    if (!mounted) return;
    mark(1);
    return () => mark(-1);
  }, [mounted, mark]);

  // Android hardware back closes the sheet instead of popping the navigator under it.
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    if (!mounted || !visible) return;
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      closeRef.current();
      return true;
    });
    return () => back.remove();
  }, [mounted, visible]);

  useEffect(() => {
    // Native driver only when the plain slide runs; half-height mode composes
    // this value with JS-driven height/drag nodes on the same card, so JS it is.
    const driver = !halfHeight;
    if (visible) {
      setMounted(true);
      if (halfHeight) {
        expandedRef.current = false;
        setExpanded(false);
        grow.setValue(0);
        dragY.setValue(0);
      }
      const a = Animated.timing(t, { toValue: 1, duration: reduced ? 0 : Motion.sheet.openMs, easing: Motion.navigation.easing, useNativeDriver: driver });
      a.start();
      return () => a.stop();
    }
    const out = Animated.timing(t, { toValue: 0, duration: reduced ? 0 : Motion.sheet.closeMs, easing: Motion.navigation.easing, useNativeDriver: driver });
    out.start(({ finished }) => {
      if (finished && alive.current) setMounted(false);
    });
    return () => out.stop();
  }, [visible, reduced, t, halfHeight, grow, dragY]);

  if (!visible && !mounted) return null;

  const slideY = t.interpolate({ inputRange: [0, 1], outputRange: [height, 0] });
  const growY = grow.interpolate({ inputRange: [0, 1], outputRange: [Math.max(0, fullH - halfH), 0] });
  const cardY: Animated.AnimatedInterpolation<number> = halfHeight
    ? Animated.add(Animated.add(slideY, growY), dragY)
    : slideY;
  const cardHeight: Animated.AnimatedInterpolation<number> | undefined = halfHeight
    ? grow.interpolate({ inputRange: [0, 1], outputRange: [halfH, fullH] })
    : undefined;

  return (
    // iOS lifts the sheet above the keyboard (padding); Android resizes the window itself (windowSoftInputMode=adjustResize)
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={[s.root, { justifyContent: isTablet ? 'center' : 'flex-end' }]} testID={testID} pointerEvents={visible ? 'auto' : 'none'}>
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: t }]}>
        <Pressable style={s.scrim} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" testID="sheet-scrim" />
      </Animated.View>
      <Animated.View
        accessibilityViewIsModal
        accessibilityLabel={accessibilityLabel}
        style={[
          s.sheet,
          isTablet && s.card,
          halfHeight && { height: cardHeight, maxHeight: undefined },
          { paddingHorizontal: gutter, paddingBottom: isTablet ? 26 : Math.max(insets?.bottom ?? 0, 12) + 26, transform: [{ translateY: cardY }] },
        ]}
      >
        <View {...(halfHeight ? pan.panHandlers : null)} testID="sheet-drag" style={s.grabHit}>
          <Pressable
            style={s.grabHit}
            hitSlop={{ top: 8, bottom: 8 }}
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel="Close sheet"
            accessibilityHint={halfHeight ? 'Drag up to expand the sheet, drag down to collapse and then close' : undefined}
          >
            <View style={s.grab} />
          </Pressable>
          {halfHeight ? (
            <View pointerEvents="none" style={{ position: 'absolute', right: gutter, top: 5 }}>
              <Icon testID="sheet-chevron" name={expanded ? 'down' : 'up'} size={19} />
            </View>
          ) : null}
        </View>
        <ScrollView style={halfHeight ? { flex: 1 } : undefined} bounces={false} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">{children}</ScrollView>
      </Animated.View>
    </KeyboardAvoidingView>
  );
}
