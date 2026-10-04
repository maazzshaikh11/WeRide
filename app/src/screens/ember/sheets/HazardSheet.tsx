/**
 * HazardSheet — Ember hazard report sheet (prototype sheet-hazard).
 * Type grid submits the mapped REAL HazardType via submitHazardReport at
 * the rider's verified position; clustering is triggered for real.
 * STUB: severity + note have no hazard_report contract fields — they stay
 * local sheet state until the contract gains them.
 */
import React, { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { HazardType } from '@app/models/hazardCluster';
import { submitHazardReport, triggerClustering } from '@hazard/services/hazardService';
import { useAppStore } from '../../../store/appStore';
import { useRidersStore } from '../../../store/ridersStore';
import { useRouteStore } from '@routing/client/routeStore';
import { useToastStore } from '../../../store/toastStore';
import { EmberColors, EmberFonts } from '../../../theme/ember';
import EmberButton from '../../../components/ember/EmberButton';
import EmberSheet from '../../../components/ember/EmberSheet';

const TYPES: { label: string; glyph: string; type: HazardType }[] = [
  { label: 'Pothole', glyph: '◉', type: 'pothole' },
  { label: 'Accident', glyph: '✖', type: 'accident' },
  { label: 'Roadblock', glyph: '⛔', type: 'other' },
  { label: 'Police check', glyph: '◷', type: 'other' },
  { label: 'Waterlogging', glyph: '≋', type: 'other' },
  { label: 'Bad stretch', glyph: '⚡', type: 'other' },
];

const SEV = ['Low', 'Medium', 'High'];

interface Props {
  visible: boolean;
  onClose: () => void;
}

export default function HazardSheet({ visible, onClose }: Props) {
  const [typeIdx, setTypeIdx] = useState(0);
  const [sev, setSev] = useState('Medium');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const groupId = useAppStore((s) => s.groupId);
  const userId = useAppStore((s) => s.userId);
  const riders = useRidersStore((s) => s.riders);
  const currentLocation = useRouteStore((s) => s.currentLocation);
  const push = useToastStore((s) => s.push);

  const submit = async () => {
    if (!groupId || !userId) return;
    const loc = currentLocation ?? riders.get(userId)?.location ?? null;
    if (loc == null) {
      push('Location not available yet — try again', 'warn');
      return;
    }
    setSubmitting(true);
    try {
      const { queued } = await submitHazardReport(
        TYPES[typeIdx].type,
        loc.lat,
        loc.lng,
        userId,
        groupId,
        loc.timestamp_hlc,
      );
      await triggerClustering(groupId);
      setNote('');
      onClose();
      push(queued ? 'Hazard queued — will sync when online' : 'Hazard reported — crew notified', queued ? 'warn' : 'success');
    } catch {
      push('Could not submit hazard — please try again', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <EmberSheet visible={visible} onClose={onClose}>
      <Text style={styles.title}>Report a hazard</Text>
      <Text style={styles.sub}>Warns everyone on this route, instantly.</Text>
      <Text style={styles.klabel}>HAZARD TYPE</Text>
      <View style={styles.grid}>
        {TYPES.map((t, i) => (
          <Text
            key={t.label}
            style={[styles.cell, i === typeIdx && styles.cellOn]}
            onPress={() => setTypeIdx(i)}
            accessibilityLabel={`Hazard type ${t.label}`}
            accessibilityRole="button"
          >
            {t.glyph} {t.label}
          </Text>
        ))}
      </View>
      <Text style={styles.klabel}>SEVERITY</Text>
      <View style={styles.sevRow}>
        {SEV.map((s) => (
          <Text
            key={s}
            style={[styles.sev, s === sev && styles.sevOn]}
            onPress={() => setSev(s)}
            accessibilityLabel={`Severity ${s}`}
            accessibilityRole="button"
          >
            {s}
          </Text>
        ))}
      </View>
      <Text style={styles.klabel}>NOTE (OPTIONAL)</Text>
      <TextInput
        style={styles.field}
        placeholder="e.g. Big crater on the left lane after the toll"
        placeholderTextColor={EmberColors.t3}
        value={note}
        onChangeText={setNote}
        multiline
        accessibilityLabel="Hazard note input"
      />
      <View style={styles.cta}>
        <EmberButton
          title={submitting ? 'Submitting…' : 'Submit report'}
          onPress={submit}
          disabled={submitting}
          accessibilityLabel="Submit hazard report"
        />
      </View>
      <Text style={styles.pinned}>📍 Pinned at your current location</Text>
    </EmberSheet>
  );
}

const styles = StyleSheet.create({
  title: { fontFamily: EmberFonts.display, fontSize: 22, color: EmberColors.t1 },
  sub: { fontFamily: EmberFonts.ui, fontSize: 13, color: EmberColors.t3, marginTop: 6, marginBottom: 4 },
  klabel: {
    fontFamily: EmberFonts.mono,
    fontSize: 10,
    letterSpacing: 1.8,
    color: EmberColors.t3,
    textTransform: 'uppercase',
    marginTop: 18,
    marginBottom: 10,
  },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  cell: {
    width: '31%',
    textAlign: 'center',
    fontFamily: EmberFonts.uiSemiBold,
    fontSize: 11.5,
    color: EmberColors.t2,
    backgroundColor: EmberColors.bg2,
    borderWidth: 1,
    borderColor: EmberColors.hair2,
    borderRadius: 12,
    paddingVertical: 14,
    overflow: 'hidden',
  },
  cellOn: { backgroundColor: EmberColors.warnSoft, borderColor: EmberColors.warn, color: EmberColors.warn },
  sevRow: { flexDirection: 'row', gap: 8 },
  sev: {
    flex: 1,
    textAlign: 'center',
    fontFamily: EmberFonts.ui,
    fontSize: 12.5,
    fontWeight: '700',
    color: EmberColors.t3,
    backgroundColor: EmberColors.bg2,
    borderWidth: 1,
    borderColor: EmberColors.hair2,
    borderRadius: 8,
    paddingVertical: 11,
    overflow: 'hidden',
  },
  sevOn: { borderColor: EmberColors.warn, color: EmberColors.warn, backgroundColor: EmberColors.warnSoft },
  field: {
    backgroundColor: EmberColors.bg2,
    borderWidth: 1,
    borderColor: EmberColors.hair2,
    borderRadius: 12,
    padding: 15,
    fontFamily: EmberFonts.ui,
    fontSize: 15,
    color: EmberColors.t1,
    minHeight: 76,
    textAlignVertical: 'top',
  },
  cta: { marginTop: 18 },
  pinned: { textAlign: 'center', color: EmberColors.t3, fontSize: 11, marginTop: 10 },
});
