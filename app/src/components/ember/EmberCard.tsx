/**
 * EmberCard — Ember surface card (prototype .card).
 * bg2 fill, hair border, xl radius, 16px padding.
 */
import React from 'react';
import { View, StyleSheet, StyleProp, ViewStyle } from 'react-native';
import { EmberColors, EmberRadius } from '../../theme/ember';

interface Props {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}

export default function EmberCard({ children, style }: Props) {
  return <View style={[styles.card, style]}>{children}</View>;
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: EmberColors.bg2,
    borderWidth: 1,
    borderColor: EmberColors.hair,
    borderRadius: EmberRadius.xl,
    padding: 16,
  },
});
