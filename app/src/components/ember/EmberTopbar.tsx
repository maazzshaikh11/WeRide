/**
 * EmberTopbar — Ember screen header (prototype .topbar).
 * Title (Space Grotesk 24) + mono uppercase sub; optional back button on the
 * left and any action slot on the right. Alerts live behind a header bell
 * (EmberIconButton with dot) — never a tab.
 */
import React from 'react';
import { View, Text, Pressable, StyleSheet, StyleProp, ViewStyle } from 'react-native';
import { EmberColors, EmberFonts } from '../../theme/ember';

interface TopbarProps {
  title: string;
  sub?: string;
  onBack?: () => void;
  backLabel?: string;
  right?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}

export function EmberBackButton({ onPress, label = 'Back' }: { onPress: () => void; label?: string }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityLabel={label}
      accessibilityRole="button"
      style={styles.round}
    >
      <Text style={styles.roundGlyph}>‹</Text>
    </Pressable>
  );
}

export function EmberIconButton({
  glyph,
  onPress,
  label,
  dot = false,
}: {
  glyph: string;
  onPress: () => void;
  label: string;
  dot?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityLabel={label}
      accessibilityRole="button"
      style={styles.round}
    >
      <Text style={styles.iconGlyph}>{glyph}</Text>
      {dot ? <View style={styles.dot} /> : null}
    </Pressable>
  );
}

export default function EmberTopbar({ title, sub, onBack, backLabel, right, style }: TopbarProps) {
  return (
    <View style={[styles.topbar, style]}>
      {onBack ? (
        <EmberBackButton onPress={onBack} label={backLabel} />
      ) : null}
      <View style={styles.titleWrap}>
        <Text style={styles.title} numberOfLines={1}>
          {title}
        </Text>
        {sub ? <Text style={styles.sub}>{sub.toUpperCase()}</Text> : null}
      </View>
      {right ?? <View style={styles.spacer} />}
    </View>
  );
}

const styles = StyleSheet.create({
  topbar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 10,
  },
  titleWrap: { flex: 1, minWidth: 0 },
  title: {
    fontFamily: EmberFonts.display,
    fontSize: 24,
    letterSpacing: 0.2,
    color: EmberColors.t1,
  },
  sub: {
    fontFamily: EmberFonts.mono,
    fontSize: 10,
    letterSpacing: 1.8,
    color: EmberColors.t3,
    textTransform: 'uppercase',
    marginTop: 2,
  },
  spacer: { width: 40 },
  round: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: EmberColors.bg2,
    borderWidth: 1,
    borderColor: EmberColors.hair,
    justifyContent: 'center',
    alignItems: 'center',
    flexShrink: 0,
  },
  roundGlyph: {
    fontSize: 26,
    lineHeight: 28,
    color: EmberColors.t1,
    marginTop: -2,
  },
  iconGlyph: {
    fontSize: 18,
    color: EmberColors.t2,
  },
  dot: {
    position: 'absolute',
    top: 9,
    right: 10,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: EmberColors.ember,
  },
});
