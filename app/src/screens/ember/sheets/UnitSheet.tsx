/**
 * UnitSheet — Ember units sheet (prototype sheet-unit).
 * Writes the real settingsStore; every distance/speed in the Ember UI
 * reformats through useUnits/formatKm immediately.
 */
import React from 'react';
import { StyleSheet, Text } from 'react-native';
import { useSettingsStore, Units } from '../../../store/settingsStore';
import { EmberColors, EmberFonts } from '../../../theme/ember';
import EmberSheet from '../../../components/ember/EmberSheet';

interface Props {
  visible: boolean;
  onClose: () => void;
}

const ROWS: { id: Units; title: string; sub: string }[] = [
  { id: 'km', title: 'Kilometres', sub: 'km, km/h' },
  { id: 'mi', title: 'Miles', sub: 'mi, mph' },
];

export default function UnitSheet({ visible, onClose }: Props) {
  const units = useSettingsStore((s) => s.units);
  const setUnits = useSettingsStore((s) => s.setUnits);

  return (
    <EmberSheet visible={visible} onClose={onClose}>
      <Text style={styles.title}>Units</Text>
      {ROWS.map((r) => (
        <Text
          key={r.id}
          style={styles.row}
          onPress={() => {
            setUnits(r.id);
            onClose();
          }}
          accessibilityLabel={`Use ${r.title}`}
          accessibilityRole="button"
        >
          <Text style={styles.rowTitle}>{r.title}{'\n'}</Text>
          <Text style={styles.rowSub}>{r.sub}</Text>
          {units === r.id ? <Text style={styles.check}> ✓</Text> : null}
        </Text>
      ))}
    </EmberSheet>
  );
}

const styles = StyleSheet.create({
  title: { fontFamily: EmberFonts.display, fontSize: 22, color: EmberColors.t1, marginBottom: 8 },
  row: {
    fontFamily: EmberFonts.ui,
    fontSize: 14.5,
    color: EmberColors.t1,
    paddingVertical: 15,
    borderBottomWidth: 1,
    borderBottomColor: EmberColors.hair,
  },
  rowTitle: { fontWeight: '700' },
  rowSub: { fontSize: 12, color: EmberColors.t3 },
  check: { color: EmberColors.ember, fontWeight: '700' },
});
