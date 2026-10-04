/**
 * EmberBadge — Ember status pill (prototype .badge).
 * Mono 9.5 uppercase; variants ember / go / ice / warn / dim.
 */
import React from 'react';
import { Text, StyleSheet, StyleProp, ViewStyle } from 'react-native';
import { EmberColors, EmberFonts, EmberRadius } from '../../theme/ember';

export type EmberBadgeVariant = 'ember' | 'go' | 'ice' | 'warn' | 'dim';

interface Props {
  label: string;
  variant?: EmberBadgeVariant;
  style?: StyleProp<ViewStyle>;
}

const VARIANTS: Record<EmberBadgeVariant, { bg: string; fg: string }> = {
  ember: { bg: EmberColors.emberSoft, fg: EmberColors.ember },
  go: { bg: EmberColors.goSoft, fg: EmberColors.go },
  ice: { bg: EmberColors.iceSoft, fg: EmberColors.ice },
  warn: { bg: EmberColors.warnSoft, fg: EmberColors.warn },
  dim: { bg: EmberColors.bg3, fg: EmberColors.t2 },
};

export default function EmberBadge({ label, variant = 'dim', style }: Props) {
  const v = VARIANTS[variant];
  return (
    <Text style={[styles.badge, { backgroundColor: v.bg, color: v.fg }, style]}>
      {label.toUpperCase()}
    </Text>
  );
}

const styles = StyleSheet.create({
  badge: {
    fontFamily: EmberFonts.monoBold,
    fontSize: 9.5,
    fontWeight: '700',
    letterSpacing: 1,
    paddingVertical: 5,
    paddingHorizontal: 10,
    borderRadius: EmberRadius.pill,
    overflow: 'hidden',
    textTransform: 'uppercase',
  },
});
