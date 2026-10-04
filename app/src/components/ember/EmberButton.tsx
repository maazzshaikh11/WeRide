/**
 * EmberButton — Ember primary action button (prototype .btn).
 * Variants: ember / go / danger / ghost / quiet. No shimmer, no gradient —
 * flat fills per the approved spec. Press scale 0.98.
 */
import React, { useRef } from 'react';
import {
  Animated,
  Pressable,
  StyleSheet,
  Text,
  PressableProps,
  StyleProp,
  ViewStyle,
} from 'react-native';
import { EmberColors, EmberFonts, EmberRadius } from '../../theme/ember';

export type EmberButtonVariant = 'ember' | 'go' | 'danger' | 'ghost' | 'quiet';

interface Props extends PressableProps {
  title: string;
  variant?: EmberButtonVariant;
  style?: StyleProp<ViewStyle>;
}

const FILL: Record<Exclude<EmberButtonVariant, 'quiet'>, { bg: string; fg: string; border?: string }> = {
  ember: { bg: EmberColors.ember, fg: '#0B0500' },
  go: { bg: EmberColors.go, fg: '#04120A' },
  danger: { bg: EmberColors.danger, fg: '#FFFFFF' },
  ghost: { bg: EmberColors.bg2, fg: EmberColors.t1, border: EmberColors.hair2 },
};

export default function EmberButton({ title, variant = 'ember', style, ...rest }: Props) {
  const scale = useRef(new Animated.Value(1)).current;

  const onPressIn = () => {
    Animated.timing(scale, { toValue: 0.98, duration: 120, useNativeDriver: true }).start();
  };
  const onPressOut = () => {
    Animated.timing(scale, { toValue: 1, duration: 120, useNativeDriver: true }).start();
  };

  if (variant === 'quiet') {
    return (
      <Pressable onPressIn={onPressIn} onPressOut={onPressOut} accessibilityRole="button" {...rest}>
        <Animated.View style={[styles.quiet, { transform: [{ scale }] }, style]}>
          <Text style={styles.quietText}>{title}</Text>
        </Animated.View>
      </Pressable>
    );
  }

  const fill = FILL[variant];
  return (
    <Pressable onPressIn={onPressIn} onPressOut={onPressOut} accessibilityRole="button" {...rest}>
      <Animated.View
        style={[
          styles.base,
          { backgroundColor: fill.bg, borderColor: fill.border ?? 'transparent' },
          { transform: [{ scale }] },
          style,
        ]}
      >
        <Text style={[styles.label, { color: fill.fg }]}>{title}</Text>
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: EmberRadius.lg,
    borderWidth: 1,
    paddingVertical: 16,
    paddingHorizontal: 20,
    width: '100%',
  },
  label: {
    fontFamily: EmberFonts.uiBold,
    fontSize: 15,
    fontWeight: '700',
    textAlign: 'center',
  },
  quiet: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    width: '100%',
  },
  quietText: {
    fontFamily: EmberFonts.uiSemiBold,
    fontSize: 14,
    fontWeight: '600',
    color: EmberColors.t2,
    textAlign: 'center',
  },
});
