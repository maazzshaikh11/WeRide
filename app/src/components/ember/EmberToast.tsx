/**
 * EmberToast — Ember toast item (prototype .toast).
 * bg3 fill, hair2 border, lg radius; variant-tinted glyph.
 * Presentational: auto-dismiss timing is the parent's job.
 */
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { EmberColors, EmberFonts, EmberRadius } from '../../theme/ember';

export type EmberToastVariant = 'success' | 'error' | 'warn' | 'info';

interface Props {
  message: string;
  variant?: EmberToastVariant;
  onDismiss?: () => void;
}

const GLYPH: Record<EmberToastVariant, { icon: string; color: string }> = {
  success: { icon: '✓', color: EmberColors.go },
  error: { icon: '!', color: EmberColors.danger },
  warn: { icon: '!', color: EmberColors.warn },
  info: { icon: 'i', color: EmberColors.ice },
};

export default function EmberToast({ message, variant = 'success', onDismiss }: Props) {
  const g = GLYPH[variant];
  return (
    <Pressable onPress={onDismiss} accessibilityLabel={`Notification: ${message}`}>
      <View style={styles.toast}>
        <Text style={[styles.glyph, { color: g.color }]}>{g.icon}</Text>
        <Text style={styles.text}>{message}</Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  toast: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: EmberColors.bg3,
    borderWidth: 1,
    borderColor: EmberColors.hair2,
    borderRadius: EmberRadius.lg,
    paddingVertical: 13,
    paddingHorizontal: 16,
  },
  glyph: {
    fontFamily: EmberFonts.uiBold,
    fontSize: 14,
    fontWeight: '700',
  },
  text: {
    flex: 1,
    fontFamily: EmberFonts.uiSemiBold,
    fontSize: 13,
    fontWeight: '600',
    color: EmberColors.t1,
  },
});
