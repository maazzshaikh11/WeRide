/**
 * B3.2 — the rider strip (spec M6.2).
 *
 * A scrollable crew roster independent of map-pin overlap. SOS riders are pinned
 * first. A fresh rider can be focused from the roster even if their pin is covered.
 */
import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import type { StripEntry } from './liveGeometry';
import { riderColor } from './riderColor';
import { MARKER_INK_DARK } from '../overlays/riderMarkerState';
import { useTheme } from '../../../theme/ThemeProvider';
import { PressableScale } from '../../../ui';
import { formatShortDistance } from '../../../utils/units';
import type { Units } from '../../../models/domain';

export function RiderStrip({
  entries,
  nameOf,
  onFocus,
  memberIds,
  units = 'km',
  mapScheme,
  testID = 'rider-strip',
}: {
  entries: StripEntry[];
  nameOf: (riderId: string) => string;
  onFocus: (riderId: string) => void;
  memberIds?: readonly string[] | null;
  units?: Units;
  mapScheme?: 'light' | 'dark';
  testID?: string;
}): React.ReactElement | null {
  const { colors } = useTheme();
  if (entries.length === 0) return null;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.root} testID={testID}>
      {entries.map((e) => {
        const name = nameOf(e.riderId);
        const initials = name
          .split(/\s+/)
          .map((w) => w[0])
          .join('')
          .slice(0, 2)
          .toUpperCase();
        const gap = e.gapM == null ? (e.status ?? 'Waiting') : formatShortDistance(e.gapM, units);
        const canFocus = e.gapM != null || e.status === 'Live';
        const fill = e.sos ? '#D7263D' : canFocus ? riderColor(e.riderId, memberIds) : colors.card2;
        const ink = e.sos ? '#FFFFFF' : canFocus ? MARKER_INK_DARK : colors.ink;
        const label = `${name}${e.sos ? ', SOS' : ''}, ${e.gapM == null ? gap : `${gap} away`}`;
        const contents = (
          <>
            <View style={[styles.avatar, { backgroundColor: fill }]}>
              <Text style={[styles.initials, { color: ink }]} maxFontSizeMultiplier={1.4}>{initials || '·'}</Text>
            </View>
            <Text style={[styles.gap, { color: (mapScheme ?? colors.scheme) === 'dark' ? '#FFFFFF' : '#000000' }]} maxFontSizeMultiplier={1.4} numberOfLines={1}>{gap}</Text>
          </>
        );
        if (!canFocus) {
          return <View key={e.riderId} accessible accessibilityLabel={label} testID={`${testID}-${e.riderId}`} style={styles.item}>{contents}</View>;
        }
        return (
          <PressableScale
            key={e.riderId}
            onPress={() => onFocus(e.riderId)}
            accessibilityRole="button"
            accessibilityLabel={`Focus ${label}`}
            testID={`${testID}-${e.riderId}`}
            style={styles.item}
          >
            {contents}
          </PressableScale>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 10 },
  item: { minWidth: 48, minHeight: 44, alignItems: 'center', gap: 2 },
  avatar: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  initials: { fontSize: 12, fontWeight: '800' },
  gap: { fontSize: 11, fontWeight: '600', maxWidth: 70, textAlign: 'center' },
});
