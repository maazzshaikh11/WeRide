/**
 * B3.2 — the rider strip (spec M6.2).
 *
 * A collapsible row of crew avatars, ordered leader-first by progress along the
 * route. SOS riders are pinned first and drawn red. Tapping an avatar focuses that
 * rider (B3.3). A solo ride shows nothing. Beyond 8 riders the overflow collapses
 * into a "+N" chip.
 */
import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { StripEntry } from './liveGeometry';
import { avatarColor } from '../../../theme/palettes';
import { MARKER_INK_DARK } from '../overlays/riderMarkerState';

export function RiderStrip({
  entries,
  overflow,
  nameOf,
  onFocus,
  testID = 'rider-strip',
}: {
  entries: StripEntry[];
  overflow: number;
  nameOf: (riderId: string) => string;
  onFocus: (riderId: string) => void;
  testID?: string;
}): React.ReactElement | null {
  const [expanded, setExpanded] = useState(false);
  // Stable colour per rider: alphabetical key, not list position (the order moves).
  const colorOf = useMemo(() => {
    const ids = [...entries.map((e) => e.riderId)].sort();
    const map = new Map(ids.map((id, i) => [id, avatarColor(i)]));
    return (id: string) => map.get(id) ?? avatarColor(0);
  }, [entries]);

  if (entries.length === 0) return null; // solo: no strip
  const shown = expanded ? entries : entries.slice(0, 3);
  const hidden = entries.length - shown.length + overflow;

  return (
    <View style={styles.root} testID={testID}>
      <Pressable
        onPress={() => setExpanded((v) => !v)}
        accessibilityRole="button"
        accessibilityLabel={expanded ? 'Collapse the rider strip' : 'Expand the rider strip'}
        accessibilityState={{ expanded }}
        testID={`${testID}-toggle`}
        style={styles.toggle}
      >
        <Text style={styles.toggleText}>{expanded ? '▾' : '▸'}</Text>
      </Pressable>
      {shown.map((e) => {
        const name = nameOf(e.riderId);
        const initials = name
          .split(/\s+/)
          .map((w) => w[0])
          .join('')
          .slice(0, 2)
          .toUpperCase();
        const gap = e.gapM >= 1000 ? `${(e.gapM / 1000).toFixed(1)} km` : `${Math.round(e.gapM)} m`;
        return (
          <Pressable
            key={e.riderId}
            onPress={() => onFocus(e.riderId)}
            accessibilityRole="button"
            accessibilityLabel={`Focus ${name}${e.sos ? ', SOS' : ''}, ${gap} away`}
            testID={`${testID}-${e.riderId}`}
            style={styles.item}
          >
            <View style={[styles.avatar, { backgroundColor: e.sos ? '#D7263D' : colorOf(e.riderId) }]}>
              <Text style={[styles.initials, { color: e.sos ? '#FFFFFF' : MARKER_INK_DARK }]} maxFontSizeMultiplier={1.4}>
                {initials || '·'}
              </Text>
            </View>
            <Text style={styles.gap} maxFontSizeMultiplier={1.4} numberOfLines={1}>
              {gap}
            </Text>
          </Pressable>
        );
      })}
      {hidden > 0 ? (
        <Pressable
          onPress={() => setExpanded(true)}
          accessibilityRole="button"
          accessibilityLabel={`${hidden} more riders`}
          testID={`${testID}-overflow`}
          style={[styles.avatar, styles.overflow]}
        >
          <Text style={styles.overflowText} maxFontSizeMultiplier={1.4}>{`+${hidden}`}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 10 },
  toggle: { width: 22, height: 34, alignItems: 'center', justifyContent: 'center' },
  toggleText: { color: '#fff', fontSize: 14 },
  item: { alignItems: 'center', gap: 2 },
  avatar: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  initials: { fontSize: 12, fontWeight: '800' },
  gap: { color: '#fff', fontSize: 9, fontWeight: '600', maxWidth: 44, textAlign: 'center' },
  overflow: { backgroundColor: 'rgba(255,255,255,0.22)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.5)' },
  overflowText: { color: '#fff', fontSize: 12, fontWeight: '800' },
});
