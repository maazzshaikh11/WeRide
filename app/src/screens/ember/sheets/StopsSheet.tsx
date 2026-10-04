/**
 * StopsSheet — Ember stops sheet (prototype sheet-stops).
 * Timeline from the REAL stopsStore (ride plan); distances from the real
 * verified position via haversine. Tapping the next stop marks it done
 * through the real markCurrentDone.
 */
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouteStore } from '@routing/client/routeStore';
import { useStopsStore } from '../../../store/stopsStore';
import { useToastStore } from '../../../store/toastStore';
import { haversineMeters } from '../../../utils/geoUtils';
import { EmberColors, EmberFonts } from '../../../theme/ember';
import EmberSheet from '../../../components/ember/EmberSheet';

interface Props {
  visible: boolean;
  onClose: () => void;
}

export default function StopsSheet({ visible, onClose }: Props) {
  const stops = useStopsStore((s) => s.stops);
  const markCurrentDone = useStopsStore((s) => s.markCurrentDone);
  const currentLocation = useRouteStore((s) => s.currentLocation);
  const push = useToastStore((s) => s.push);

  const done = (name: string) => {
    markCurrentDone();
    push(`Marked "${name}" as reached`, 'success');
  };

  return (
    <EmberSheet visible={visible} onClose={onClose}>
      <Text style={styles.title}>Stops</Text>
      <Text style={styles.sub}>Tap the next stop to mark it done</Text>
      {stops.length === 0 ? <Text style={styles.empty}>No stops planned.</Text> : null}
      {stops.map((stop, i) => {
        const isDone = stop.status === 'done';
        const isNext = stop.status === 'current';
        const distKm =
          currentLocation && stop.lat != null && stop.lng != null
            ? haversineMeters(currentLocation.lat, currentLocation.lng, stop.lat, stop.lng) / 1000
            : null;
        const meta = isDone
          ? 'DONE'
          : isNext
            ? `${distKm != null ? `${distKm < 10 ? distKm.toFixed(1) : Math.round(distKm)} KM · ` : ''}NEXT`
            : `${distKm != null ? `${distKm < 10 ? distKm.toFixed(1) : Math.round(distKm)} KM · ` : ''}UPCOMING`;
        return (
          <Pressable
            key={stop.id}
            onPress={isNext ? () => done(stop.name) : undefined}
            accessibilityLabel={isNext ? `Mark stop ${stop.name} done` : `Stop ${stop.name}`}
            accessibilityRole={isNext ? 'button' : undefined}
            style={styles.row}
          >
            <View style={[styles.dot, isDone && styles.dotDone, isNext && styles.dotNext]}>
              <Text style={[styles.dotText, (isDone || isNext) && styles.dotTextOn]}>
                {isDone ? '✓' : i === stops.length - 1 ? '🏁' : String(i + 1)}
              </Text>
            </View>
            <View style={styles.textWrap}>
              <Text style={styles.name}>{stop.name}</Text>
              <Text style={styles.meta}>{meta}</Text>
            </View>
          </Pressable>
        );
      })}
    </EmberSheet>
  );
}

const styles = StyleSheet.create({
  title: { fontFamily: EmberFonts.display, fontSize: 22, color: EmberColors.t1 },
  sub: { fontFamily: EmberFonts.ui, fontSize: 13, color: EmberColors.t3, marginTop: 6, marginBottom: 6 },
  empty: { fontFamily: EmberFonts.ui, fontSize: 13, color: EmberColors.t3, marginTop: 12 },
  row: { flexDirection: 'row', gap: 14, alignItems: 'flex-start', paddingVertical: 13, borderBottomWidth: 1, borderBottomColor: EmberColors.hair },
  dot: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: EmberColors.bg3,
    borderWidth: 1.5,
    borderColor: EmberColors.hair2,
    justifyContent: 'center',
    alignItems: 'center',
  },
  dotDone: { backgroundColor: EmberColors.goSoft, borderColor: EmberColors.go },
  dotNext: { backgroundColor: EmberColors.emberSoft, borderColor: EmberColors.ember },
  dotText: { fontSize: 13, fontWeight: '700', color: EmberColors.t3 },
  dotTextOn: { color: EmberColors.t1 },
  textWrap: { flex: 1 },
  name: { fontFamily: EmberFonts.uiSemiBold, fontSize: 14, color: EmberColors.t1 },
  meta: { fontFamily: EmberFonts.mono, fontSize: 11.5, color: EmberColors.t3, marginTop: 2 },
});
