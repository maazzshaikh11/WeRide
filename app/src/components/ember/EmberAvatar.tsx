/**
 * EmberAvatar — Ember rider avatar + overlap stack (prototype .avatar / .astack).
 * Variant tints map to the prototype gradients (ember/ice/go/warn); rendered
 * as solid fills — React Native has no CSS gradients without a native dep.
 * Stack overlaps -9px with a bg1 border; overflow renders a bg3 "+N" chip.
 */
import React from 'react';
import { View, Text, StyleSheet, StyleProp, ViewStyle } from 'react-native';
import { EmberAvatarGradients, EmberColors, EmberFonts } from '../../theme/ember';

export type EmberAvatarVariant = keyof typeof EmberAvatarGradients;

const SOLID: Record<EmberAvatarVariant, string> = {
  ember: EmberAvatarGradients.ember[0],
  ice: EmberAvatarGradients.ice[0],
  go: EmberAvatarGradients.go[0],
  warn: EmberAvatarGradients.warn[0],
};

const INK: Record<EmberAvatarVariant, string> = {
  ember: '#0B0500',
  ice: '#04121F',
  go: '#04120A',
  warn: '#140B00',
};

export function initialsOf(name: string): string {
  return name.replace(/[^a-zA-Z]/g, '').slice(0, 2).toUpperCase() || '??';
}

interface AvatarProps {
  label: string;
  variant?: EmberAvatarVariant;
  size?: number;
  style?: StyleProp<ViewStyle>;
}

export function EmberAvatar({ label, variant = 'ember', size = 40, style }: AvatarProps) {
  return (
    <View
      style={[
        styles.avatar,
        { width: size, height: size, borderRadius: size / 2, backgroundColor: SOLID[variant] },
        style,
      ]}
    >
      <Text style={[styles.initials, { fontSize: Math.max(10, size * 0.32), color: INK[variant] }]}>
        {initialsOf(label)}
      </Text>
    </View>
  );
}

interface StackProps {
  names: string[];
  max?: number;
  size?: number;
}

const STACK_VARIANTS: EmberAvatarVariant[] = ['ember', 'ice', 'go', 'warn'];

export function EmberAvatarStack({ names, max = 4, size = 30 }: StackProps) {
  const shown = names.slice(0, max);
  if (shown.length === 0) return null;
  return (
    <View style={styles.row}>
      {shown.map((name, i) => (
        <View key={`${name}-${i}`} style={[styles.stackItem, { marginLeft: i === 0 ? 0 : -9 }]}>
          <EmberAvatar label={name} variant={STACK_VARIANTS[i % STACK_VARIANTS.length]} size={size} />
        </View>
      ))}
      {names.length > max ? (
        <View
          style={[
            styles.more,
            { width: size, height: size, borderRadius: size / 2, marginLeft: -9 },
          ]}
        >
          <Text style={[styles.moreText, { fontSize: Math.max(9, size * 0.32) }]}>
            +{names.length - max}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  avatar: {
    justifyContent: 'center',
    alignItems: 'center',
    flexShrink: 0,
  },
  initials: {
    fontFamily: EmberFonts.display,
    fontWeight: '700',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  stackItem: {
    borderWidth: 2.5,
    borderColor: EmberColors.bg1,
    borderRadius: 999,
  },
  more: {
    backgroundColor: EmberColors.bg3,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 2.5,
    borderColor: EmberColors.bg1,
  },
  moreText: {
    fontFamily: EmberFonts.ui,
    color: EmberColors.t2,
  },
});
