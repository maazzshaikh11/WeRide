/**
 * RouteBottomSheet — Google-Maps-style draggable bottom sheet for the map.
 *
 * The four control cards (SOS / Signal / Hazard / Talk) are the sheet's HEADER
 * and stay on screen; the route details (RouteDetailsContent) fill in BELOW the
 * cards. Detents: peek (handle + cards), half, full. Dragging the handle/header
 * moves between them; the sheet never opens full-screen.
 *
 * Non-modal: the sheet floats over the map with `pointerEvents="box-none"`, so
 * the map stays usable around it. Imperative `expand()` / `collapse()` let the
 * speed/ETA cluster open it (the old arrow chip is gone).
 */
import React, { forwardRef, useCallback, useImperativeHandle, useRef, useState } from 'react';
import { Animated, PanResponder, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { GARAGE_COLUMN, useResponsive } from '../theme/responsive';
import { useStyles } from '../theme/ThemeProvider';
import { Motion, useReducedMotion } from '../ui/motion';

export const ROUTE_SHEET_HANDLE_H = 26;

export interface RouteBottomSheetHandle {
  expand: () => void;
  collapse: () => void;
}

export interface RouteBottomSheetProps {
  /** The four control cards: SOS (hold) ∙ Signal ∙ Hazard ∙ Talk (hold). */
  header: React.ReactNode;
  /** Height of the header row (the cards) in px. */
  headerHeight: number;
  /** Space below the cards (clears the home indicator / nav bar). */
  bottomPad?: number;
  children: React.ReactNode;
  testID?: string;
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

const RouteBottomSheet = forwardRef<RouteBottomSheetHandle, RouteBottomSheetProps>(function RouteBottomSheet(
  { header, headerHeight, bottomPad: bottomPadProp, children, testID },
  ref,
) {
  const { height } = useWindowDimensions();
  const { isTablet, gutter } = useResponsive();
  const reduced = useReducedMotion();
  const reducedRef = useRef(reduced);
  reducedRef.current = reduced;

  const bottomPad = bottomPadProp ?? 12;
  const peekH = ROUTE_SHEET_HANDLE_H + headerHeight + bottomPad;
  const fullH = Math.round(height * 0.84);
  const halfH = Math.min(fullH, Math.max(peekH + 150, Math.round(height * 0.5)));
  // translateY per detent (0 = fully open at the top of the sheet).
  const detentY = [fullH - peekH, fullH - halfH, 0];
  const detentsRef = useRef(detentY);
  detentsRef.current = detentY;
  const idx = useRef(0);
  const [detentIdx, setDetentIdx] = useState(0);
  const y = useRef(new Animated.Value(detentY[0])).current;
  const dragBase = useRef(detentY[0]);

  const animateTo = useCallback(
    (i: number) => {
      const ds = detentsRef.current;
      idx.current = clamp(i, 0, ds.length - 1);
      setDetentIdx(idx.current);
      Animated.timing(y, { toValue: ds[idx.current], duration: reducedRef.current ? 0 : Motion.sheet.settleMs, easing: Motion.navigation.easing, useNativeDriver: true }).start();
    },
    [y],
  );

  useImperativeHandle(ref, () => ({ expand: () => animateTo(1), collapse: () => animateTo(0) }), [animateTo]);

  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dy) > 6 && Math.abs(g.dy) > Math.abs(g.dx),
      onMoveShouldSetPanResponderCapture: (_e, g) => Math.abs(g.dy) > 6 && Math.abs(g.dy) > Math.abs(g.dx),
      onPanResponderGrant: () => {
        dragBase.current = detentsRef.current[idx.current];
        y.stopAnimation((position) => { dragBase.current = position; });
      },
      onPanResponderMove: (_e, g) => {
        y.setValue(clamp(dragBase.current + g.dy, 0, detentsRef.current[0]));
      },
      onPanResponderTerminate: () => animateTo(idx.current),
      onPanResponderRelease: (_e, g) => {
        const ds = detentsRef.current;
        const projected = clamp(dragBase.current + g.dy, 0, ds[0]);
        let target = idx.current;
        let best = Infinity;
        ds.forEach((val, i) => {
          const d = Math.abs(val - projected);
          if (d < best) {
            best = d;
            target = i;
          }
        });
        // Flick nudge in the direction of the gesture.
        if (g.vy < -0.6 && target <= idx.current && idx.current < ds.length - 1) target = idx.current + 1;
        else if (g.vy > 0.6 && target >= idx.current && idx.current > 0) target = idx.current - 1;
        animateTo(target);
      },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
  ).current;

  const s = useStyles(({ colors }) => ({
    root: { ...StyleSheet.absoluteFillObject, zIndex: 30 },
    sheet: {
      position: 'absolute', left: 0, right: 0,
      backgroundColor: colors.bg,
      borderTopLeftRadius: 30, borderTopRightRadius: 30,
      borderTopWidth: 1.5, borderLeftWidth: 1.5, borderRightWidth: 1.5, borderColor: colors.line,
    },
    card: { alignSelf: 'center', width: '100%', maxWidth: GARAGE_COLUMN, borderRadius: 30, borderWidth: 1.5 },
    drag: {},
    grabHit: { height: ROUTE_SHEET_HANDLE_H, alignItems: 'center', justifyContent: 'center' },
    grab: { width: 44, height: 5, borderRadius: 3, backgroundColor: colors.line2 },
    body: { flex: 1 },
  }));

  // The sheet's top edge when fully open, then pushed down per detent.
  const sheetTop = height - fullH;

  return (
    <View style={s.root} pointerEvents="box-none" testID={testID}>
      {/* Drag the sheet up → a tap anywhere on the map drops it back down. */}
      {detentIdx > 0 ? (
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={() => animateTo(0)}
          accessibilityLabel="Collapse route details"
          testID="route-sheet-scrim"
        />
      ) : null}
      <Animated.View
        style={[
          s.sheet,
          isTablet && s.card,
          { top: sheetTop, height: fullH, paddingHorizontal: gutter, transform: [{ translateY: y }] },
        ]}
      >
        <View {...pan.panHandlers} style={s.drag} testID="route-sheet-drag">
          <Pressable
            style={s.grabHit}
            hitSlop={{ top: 10, bottom: 10 }}
            onPress={() => animateTo(detentIdx > 0 ? 0 : 1)}
            accessibilityRole="button"
            accessibilityLabel="Route details — tap to expand or collapse"
            testID="route-sheet-handle"
          >
            <View style={s.grab} />
          </Pressable>
          {header}
        </View>
        {/* The collapsed sheet shows the cards raised by this gap; the details
            (body) start below the screen edge and slide up when dragged. */}
        <View style={{ height: bottomPad }} />
        <ScrollView style={s.body} contentContainerStyle={{ paddingTop: 10, paddingBottom: 24 }} showsVerticalScrollIndicator={false} bounces={false}>
          {children}
        </ScrollView>
      </Animated.View>
    </View>
  );
});

export default RouteBottomSheet;
