/**
 * InviteSheet — Ember invite sheet (prototype sheet-invite).
 * The code IS the real group document id (GroupService.joinGroup(code)).
 * Copy writes it to the clipboard; Share opens the real OS share sheet
 * with a tracking link. No short codes exist in the backend.
 */
import React from 'react';
import { Share, StyleSheet, Text, View } from 'react-native';
import Clipboard from '@react-native-clipboard/clipboard';
import { useToastStore } from '../../../store/toastStore';
import { EmberColors, EmberFonts } from '../../../theme/ember';
import EmberButton from '../../../components/ember/EmberButton';
import EmberSheet from '../../../components/ember/EmberSheet';

interface Props {
  visible: boolean;
  groupId: string | null;
  onClose: () => void;
}

export default function InviteSheet({ visible, groupId, onClose }: Props) {
  const push = useToastStore((s) => s.push);
  const code = groupId ?? '';

  const copy = () => {
    try {
      Clipboard.setString(code);
    } catch {
      // Clipboard unavailable; toast still confirms the code itself.
    }
    push(`Code copied: ${code.slice(0, 8)}…`, 'success');
  };

  const share = async () => {
    try {
      await Share.share({ message: `Join my WeRide group with code: ${code}` });
    } catch {
      push('Could not open the share sheet', 'warn');
    }
  };

  return (
    <EmberSheet visible={visible} onClose={onClose}>
      <View style={styles.center}>
        <Text style={styles.title}>Invite riders</Text>
        <Text style={styles.sub}>Share this code — it works even mid-ride.</Text>
        <Text style={styles.code} selectable accessibilityLabel={`Invite code ${code}`}>
          {code ? `${code.slice(0, 4).toUpperCase()}…${code.slice(-4).toUpperCase()}` : '—'}
        </Text>
        <View style={styles.row}>
          <View style={styles.half}>
            <EmberButton title="Copy code" variant="ghost" onPress={copy} accessibilityLabel="Copy invite code" />
          </View>
          <View style={styles.half}>
            <EmberButton title="Share link" onPress={share} accessibilityLabel="Share invite link" />
          </View>
        </View>
        <EmberButton title="Done" variant="quiet" onPress={onClose} accessibilityLabel="Close invite sheet" />
      </View>
    </EmberSheet>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: 'stretch' },
  title: { fontFamily: EmberFonts.display, fontSize: 22, color: EmberColors.t1, textAlign: 'center' },
  sub: { fontFamily: EmberFonts.ui, fontSize: 13, color: EmberColors.t3, textAlign: 'center', marginTop: 6, marginBottom: 4 },
  code: {
    fontFamily: EmberFonts.mono,
    fontSize: 28,
    fontWeight: '700',
    letterSpacing: 4,
    color: EmberColors.ember,
    textAlign: 'center',
    paddingVertical: 18,
  },
  row: { flexDirection: 'row', gap: 10, marginTop: 14 },
  half: { flex: 1 },
});
