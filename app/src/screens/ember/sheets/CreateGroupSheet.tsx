/**
 * CreateGroupSheet — Ember create-group sheet (prototype sheet-create).
 * Name + start point are written to the REAL groups backend via
 * GroupService.createGroup(name, plan) (start is geocoded for real).
 * STUB (explicit, not silent): ride type + start time have no backend
 * field — GroupService.createGroup only persists name + ride_plan, so the
 * selections are kept as local sheet state until a
 * groups/{id}.ride_type | scheduled_at field exists.
 */
import React, { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { GroupService } from '@routing/group/groupService';
import { geocodeSearch } from '../../../utils/geocode';
import { useAppStore } from '../../../store/appStore';
import { useToastStore } from '../../../store/toastStore';
import { EmberColors, EmberFonts } from '../../../theme/ember';
import EmberButton from '../../../components/ember/EmberButton';
import EmberSheet from '../../../components/ember/EmberSheet';

const TYPES = ['City cruise', 'Highway', 'Ghats', 'Offroad'];

interface Props {
  visible: boolean;
  onClose: () => void;
  onCreated: (groupId: string) => void;
}

export default function CreateGroupSheet({ visible, onClose, onCreated }: Props) {
  const [name, setName] = useState('');
  const [type, setType] = useState(TYPES[0]);
  const [startLabel, setStartLabel] = useState('');
  const [when, setWhen] = useState('');
  const [publishing, setPublishing] = useState(false);
  const setGroupId = useAppStore((s) => s.setGroupId);
  const push = useToastStore((s) => s.push);

  const publish = async () => {
    const trimmed = name.trim();
    if (!trimmed) {
      push('Give your group a name first', 'warn');
      return;
    }
    setPublishing(true);
    try {
      let start: { label: string; lat: number; lng: number } | null = null;
      if (startLabel.trim()) {
        const results = await geocodeSearch(startLabel.trim(), 1);
        if (results[0]) start = results[0];
      }
      const groupId = await new GroupService().createGroup(trimmed, {
        start,
        destination: null,
        stops: [],
      });
      setGroupId(groupId);
      push('Group published — share the code!', 'success');
      onCreated(groupId);
    } catch (e) {
      push('Failed to create group', 'error');
    } finally {
      setPublishing(false);
    }
  };

  return (
    <EmberSheet visible={visible} onClose={onClose}>
      <Text style={styles.title}>Create a group</Text>
      <Text style={styles.sub}>Set it up, share the code, ride.</Text>

      <Text style={styles.klabel}>GROUP NAME</Text>
      <TextInput
        style={styles.field}
        placeholder="Saturday Coast Run"
        placeholderTextColor={EmberColors.t3}
        value={name}
        onChangeText={setName}
        accessibilityLabel="Group name input"
      />

      <Text style={styles.klabel}>RIDE TYPE</Text>
      <View style={styles.chipRow}>
        {TYPES.map((t) => (
          <Text
            key={t}
            style={[styles.chip, t === type && styles.chipOn]}
            onPress={() => setType(t)}
            accessibilityLabel={`Ride type ${t}`}
            accessibilityRole="button"
          >
            {t}
          </Text>
        ))}
      </View>

      <Text style={styles.klabel}>START POINT</Text>
      <TextInput
        style={styles.field}
        placeholder="Search a start place"
        placeholderTextColor={EmberColors.t3}
        value={startLabel}
        onChangeText={setStartLabel}
        accessibilityLabel="Start point input"
      />

      <Text style={styles.klabel}>WHEN</Text>
      <TextInput
        style={styles.field}
        placeholder="Sat, 6:30 AM"
        placeholderTextColor={EmberColors.t3}
        value={when}
        onChangeText={setWhen}
        accessibilityLabel="Start time input"
      />

      <View style={styles.cta}>
        <EmberButton
          title={publishing ? 'Publishing…' : 'Publish group'}
          onPress={publish}
          disabled={publishing}
          accessibilityLabel="Publish group"
        />
      </View>
    </EmberSheet>
  );
}

const styles = StyleSheet.create({
  title: { fontFamily: EmberFonts.display, fontSize: 22, color: EmberColors.t1 },
  sub: { fontFamily: EmberFonts.ui, fontSize: 13, color: EmberColors.t3, marginTop: 4, marginBottom: 6 },
  klabel: {
    fontFamily: EmberFonts.mono,
    fontSize: 10,
    letterSpacing: 1.8,
    color: EmberColors.t3,
    textTransform: 'uppercase',
    marginTop: 18,
    marginBottom: 10,
  },
  field: {
    backgroundColor: EmberColors.bg2,
    borderWidth: 1,
    borderColor: EmberColors.hair2,
    borderRadius: 12,
    paddingVertical: 15,
    paddingHorizontal: 16,
    fontFamily: EmberFonts.ui,
    fontSize: 15,
    color: EmberColors.t1,
  },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    fontFamily: EmberFonts.uiSemiBold,
    fontSize: 12.5,
    fontWeight: '600',
    color: EmberColors.t2,
    backgroundColor: EmberColors.bg2,
    borderWidth: 1,
    borderColor: EmberColors.hair2,
    borderRadius: 99,
    paddingVertical: 8,
    paddingHorizontal: 14,
    overflow: 'hidden',
  },
  chipOn: { backgroundColor: EmberColors.emberSoft, borderColor: EmberColors.ember, color: EmberColors.ember },
  cta: { marginTop: 20 },
});
