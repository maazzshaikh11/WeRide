/**
 * JoinSheet — Ember join sheet (prototype sheet-join).
 * Code join hits the REAL GroupService.joinGroup. Paste reads the real
 * clipboard. STUB: QR scan needs a camera-scanner dep that is not
 * installed (missing: react-native-vision-camera + code-scanner) — the
 * button says so instead of dead-ending.
 */
import React, { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import Clipboard from '@react-native-clipboard/clipboard';
import { GroupService } from '@routing/group/groupService';
import { useToastStore } from '../../../store/toastStore';
import { EmberColors, EmberFonts } from '../../../theme/ember';
import EmberButton from '../../../components/ember/EmberButton';
import EmberSheet from '../../../components/ember/EmberSheet';

interface Props {
  visible: boolean;
  onClose: () => void;
  onJoined: (groupId: string) => void;
}

export default function JoinSheet({ visible, onClose, onJoined }: Props) {
  const [code, setCode] = useState('');
  const [joining, setJoining] = useState(false);
  const push = useToastStore((s) => s.push);

  const paste = async () => {
    try {
      const text = await Clipboard.getString();
      setCode(text.trim());
    } catch {
      push('Could not read the clipboard', 'warn');
    }
  };

  const join = async () => {
    const trimmed = code.trim();
    if (!trimmed) {
      push('Enter an invite code first', 'warn');
      return;
    }
    setJoining(true);
    try {
      await new GroupService().joinGroup(trimmed);
      setCode('');
      onJoined(trimmed);
    } catch (e: any) {
      push(e?.message ?? 'Failed to join group', 'error');
    } finally {
      setJoining(false);
    }
  };

  return (
    <EmberSheet visible={visible} onClose={onClose}>
      <Text style={styles.title}>Join a group</Text>
      <Text style={styles.sub}>Got a code from your crew? Drop it in.</Text>
      <Text style={styles.klabel}>INVITE CODE</Text>
      <View style={styles.codeRow}>
        <TextInput
          style={[styles.field, styles.codeField]}
          placeholder="Group code"
          placeholderTextColor={EmberColors.t3}
          value={code}
          onChangeText={setCode}
          autoCapitalize="none"
          accessibilityLabel="Invite code input"
        />
        <EmberButton title="Paste" variant="ghost" onPress={paste} accessibilityLabel="Paste invite code" />
      </View>
      <View style={styles.cta}>
        <EmberButton
          title={joining ? 'Joining…' : 'Join group'}
          onPress={join}
          disabled={joining}
          accessibilityLabel="Join group"
        />
      </View>
      <EmberButton
        title="Scan QR instead"
        variant="ghost"
        onPress={() => push('QR scanning needs a camera-scanner build — ask for the code instead', 'warn')}
        accessibilityLabel="Scan QR instead"
      />
    </EmberSheet>
  );
}

const styles = StyleSheet.create({
  title: { fontFamily: EmberFonts.display, fontSize: 22, color: EmberColors.t1 },
  sub: { fontFamily: EmberFonts.ui, fontSize: 13, color: EmberColors.t3, marginTop: 6, marginBottom: 6 },
  klabel: {
    fontFamily: EmberFonts.mono,
    fontSize: 10,
    letterSpacing: 1.8,
    color: EmberColors.t3,
    textTransform: 'uppercase',
    marginTop: 18,
    marginBottom: 10,
  },
  codeRow: { flexDirection: 'row', gap: 10, alignItems: 'center' },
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
  codeField: { flex: 1 },
  cta: { marginTop: 14, marginBottom: 10 },
});
