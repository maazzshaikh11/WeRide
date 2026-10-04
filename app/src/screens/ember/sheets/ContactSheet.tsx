/**
 * ContactSheet — Ember add-contact sheet (prototype sheet-contact).
 * Writes the REAL device-local emergencyContactsStore (read by the SOS
 * countdown + SOS active screens). STUB: no backend collection exists
 * (missing: users/{uid}.emergency_contacts endpoint) — on-device only.
 */
import React, { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { useEmergencyContactsStore } from '../../../store/emergencyContactsStore';
import { useToastStore } from '../../../store/toastStore';
import { EmberColors, EmberFonts } from '../../../theme/ember';
import EmberButton from '../../../components/ember/EmberButton';
import EmberSheet from '../../../components/ember/EmberSheet';

const CHANNELS = ['SMS', 'Call', 'WhatsApp'];

interface Props {
  visible: boolean;
  onClose: () => void;
}

export default function ContactSheet({ visible, onClose }: Props) {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [channels, setChannels] = useState<string[]>(['SMS', 'Call']);
  const addContact = useEmergencyContactsStore((s) => s.addContact);
  const push = useToastStore((s) => s.push);

  const toggle = (c: string) =>
    setChannels((prev) => (prev.includes(c) ? prev.filter((x) => x !== c) : [...prev, c]));

  const add = () => {
    if (!name.trim() || !phone.trim()) {
      push('Enter a name and phone number', 'warn');
      return;
    }
    addContact({ name: name.trim(), phone: phone.trim(), channels });
    setName('');
    setPhone('');
    onClose();
    push(`${name.trim()} added as emergency contact`, 'success');
  };

  return (
    <EmberSheet visible={visible} onClose={onClose}>
      <Text style={styles.title}>Add emergency contact</Text>
      <Text style={styles.sub}>They get your live location if you ever hit SOS.</Text>
      <Text style={styles.klabel}>NAME</Text>
      <TextInput
        style={styles.field}
        placeholder="Name"
        placeholderTextColor={EmberColors.t3}
        value={name}
        onChangeText={setName}
        accessibilityLabel="Contact name input"
      />
      <Text style={styles.klabel}>PHONE</Text>
      <TextInput
        style={styles.field}
        placeholder="+91 98XXX XXXXX"
        placeholderTextColor={EmberColors.t3}
        value={phone}
        onChangeText={setPhone}
        keyboardType="phone-pad"
        accessibilityLabel="Contact phone input"
      />
      <Text style={styles.klabel}>NOTIFY VIA</Text>
      <View style={styles.chipRow}>
        {CHANNELS.map((c) => (
          <Text
            key={c}
            style={[styles.chip, channels.includes(c) && styles.chipOn]}
            onPress={() => toggle(c)}
            accessibilityLabel={`Channel ${c}`}
            accessibilityRole="button"
          >
            {c}
          </Text>
        ))}
      </View>
      <View style={styles.cta}>
        <EmberButton title="Add contact" onPress={add} accessibilityLabel="Add emergency contact" />
      </View>
    </EmberSheet>
  );
}

const styles = StyleSheet.create({
  title: { fontFamily: EmberFonts.display, fontSize: 22, color: EmberColors.t1 },
  sub: { fontFamily: EmberFonts.ui, fontSize: 13, color: EmberColors.t3, marginTop: 6, marginBottom: 4 },
  klabel: {
    fontFamily: EmberFonts.mono, fontSize: 10, letterSpacing: 1.8, color: EmberColors.t3,
    textTransform: 'uppercase', marginTop: 18, marginBottom: 10,
  },
  field: {
    backgroundColor: EmberColors.bg2, borderWidth: 1, borderColor: EmberColors.hair2,
    borderRadius: 12, paddingVertical: 15, paddingHorizontal: 16,
    fontFamily: EmberFonts.ui, fontSize: 15, color: EmberColors.t1,
  },
  chipRow: { flexDirection: 'row', gap: 8 },
  chip: {
    fontFamily: EmberFonts.uiSemiBold, fontSize: 12.5, color: EmberColors.t2,
    backgroundColor: EmberColors.bg2, borderWidth: 1, borderColor: EmberColors.hair2,
    borderRadius: 99, paddingVertical: 8, paddingHorizontal: 14, overflow: 'hidden',
  },
  chipOn: { backgroundColor: EmberColors.emberSoft, borderColor: EmberColors.ember, color: EmberColors.ember },
  cta: { marginTop: 20 },
});
