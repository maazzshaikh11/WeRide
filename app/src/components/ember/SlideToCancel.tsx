/**
 * SlideToCancel — Ember slide-to-cancel bar (prototype .cancelbar).
 * Drag the knob right; releasing past 75% of travel cancels (onCancel).
 * Releasing short snaps back. Green knob, mono label.
 */
import React, { useRef, useState } from 'react';
import { Animated, LayoutChangeEvent, PanResponder, StyleSheet, Text, View } from 'react-native';
import { EmberColors, EmberFonts, EmberRadius } from '../../theme/ember';

const KNOB_WIDTH = 64;
const PAD = 6;

interface Props {
  onCancel: () => void;
  label?: string;
}

export default function SlideToCancel({ onCancel, label = 'SLIDE TO CANCEL' }: Props) {
  const [trackWidth, setTrackWidth] = useState(0);
  const dragX = useRef(new Animated.Value(0)).current;
  const grantX = useRef(0);
  const currentX = useRef(0);

  const maxTravel = Math.max(0, trackWidth - KNOB_WIDTH - PAD * 2);

  const onLayout = (e: LayoutChangeEvent) => {
    setTrackWidth(e.nativeEvent.layout.width);
  };

  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: () => {
        grantX.current = currentX.current;
      },
      onPanResponderMove: (_e, g) => {
        const next = Math.max(0, Math.min(maxTravel, grantX.current + g.dx));
        currentX.current = next;
        dragX.setValue(next);
      },
      onPanResponderRelease: () => {
        if (maxTravel > 0 && currentX.current >= maxTravel * 0.75) {
          currentX.current = 0;
          dragX.setValue(0);
          onCancel();
        } else {
          currentX.current = 0;
          Animated.timing(dragX, {
            toValue: 0,
            duration: 200,
            useNativeDriver: false,
            easing: (t: number) => t,
          }).start();
        }
      },
    }),
  ).current;

  return (
    <View style={styles.bar} onLayout={onLayout} {...pan.panHandlers} accessibilityRole="button" accessibilityLabel={label}>
      <Animated.View style={[styles.knob, { transform: [{ translateX: dragX }] }]}>
        <Text style={styles.knobGlyph}>✕</Text>
      </Animated.View>
      <Text style={styles.label}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    backgroundColor: EmberColors.bg3,
    borderWidth: 1,
    borderColor: EmberColors.hair2,
    borderRadius: EmberRadius.pill,
    padding: PAD,
    justifyContent: 'center',
  },
  knob: {
    width: KNOB_WIDTH,
    paddingVertical: 16,
    borderRadius: EmberRadius.pill,
    backgroundColor: EmberColors.go,
    justifyContent: 'center',
    alignItems: 'center',
  },
  knobGlyph: {
    fontSize: 13,
    fontWeight: '800',
    color: '#04120A',
  },
  label: {
    position: 'absolute',
    left: 0,
    right: 0,
    textAlign: 'center',
    fontFamily: EmberFonts.mono,
    fontSize: 11,
    letterSpacing: 1.5,
    color: EmberColors.t2,
  },
});
