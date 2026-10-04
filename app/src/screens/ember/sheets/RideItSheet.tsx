/**
 * RideItSheet — Ember ride-mode fork (prototype sheet-rideit).
 * Follow track line vs turn-by-turn; the pick is handed to Live, which
 * renders the destination header (track) or the nav banner (turn-by-turn).
 * Turn-by-turn here means destination guidance from the real route —
 * there is no maneuver backend, so no fake turn instructions are shown.
 */
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { EmberColors, EmberFonts } from '../../../theme/ember';
import EmberCard from '../../../components/ember/EmberCard';
import EmberSheet from '../../../components/ember/EmberSheet';

export type RideMode = 'track' | 'nav';

interface Props {
  visible: boolean;
  groupName: string;
  onClose: () => void;
  onPick: (mode: RideMode) => void;
}

export default function RideItSheet({ visible, groupName, onClose, onPick }: Props) {
  return (
    <EmberSheet visible={visible} onClose={onClose}>
      <Text style={styles.title}>How do you want to ride?</Text>
      <Text style={styles.sub}>{groupName} · tap a mode to roll</Text>
      <EmberCard style={styles.opt}>
        <Text
          onPress={() => onPick('track')}
          accessibilityLabel="Follow track line"
          accessibilityRole="button"
        >
          <Text style={styles.optTitle}>Follow track line{'\n'}</Text>
          <Text style={styles.optBody}>Ride the planned route, crew positions live</Text>
        </Text>
      </EmberCard>
      <EmberCard style={styles.opt}>
        <Text
          onPress={() => onPick('nav')}
          accessibilityLabel="Turn-by-turn navigation"
          accessibilityRole="button"
        >
          <Text style={styles.optTitle}>Turn-by-turn navigation{'\n'}</Text>
          <Text style={styles.optBody}>Destination guidance + live crew on the ride</Text>
        </Text>
      </EmberCard>
      <View style={styles.pad} />
    </EmberSheet>
  );
}

const styles = StyleSheet.create({
  title: { fontFamily: EmberFonts.display, fontSize: 22, color: EmberColors.t1 },
  sub: { fontFamily: EmberFonts.ui, fontSize: 13, color: EmberColors.t3, marginTop: 6, marginBottom: 14 },
  opt: { marginBottom: 12, padding: 18 },
  optTitle: { fontFamily: EmberFonts.uiSemiBold, fontSize: 15.5, color: EmberColors.t1 },
  optBody: { fontFamily: EmberFonts.ui, fontSize: 12.5, color: EmberColors.t2 },
  pad: { height: 6 },
});
