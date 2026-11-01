/**
 * ScanCodeSheet — join a crew by pointing the camera at an invitation QR.
 * The invite sheet encodes the plain join code (utils/qr.ts), so a scanned QR
 * whose text sanitises to a valid code joins the crew immediately.
 *
 * Full-screen scanner: the camera fills the screen and the aim square is centred.
 * A plain RN Modal, not the app Sheet — Android cannot paint a camera surface
 * inside a transform-animated parent, and a small boxed preview inside a modal
 * painted a black rectangle instead of the preview.
 * shortcut: no torch toggle and no gallery import; upgrade is a torch button.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { Linking, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { Camera, useCameraDevice, useCameraPermission, useCodeScanner } from 'react-native-vision-camera';
import { useTheme } from '../theme/ThemeProvider';
import { Button, Icon } from '../ui';

export interface ScanCodeSheetProps {
  visible: boolean;
  onClose: () => void;
  onScanned: (text: string) => void;
}

export default function ScanCodeSheet({ visible, onClose, onScanned }: ScanCodeSheetProps) {
  const { colors, type } = useTheme();
  const device = useCameraDevice('back');
  const { hasPermission, requestPermission } = useCameraPermission();
  const [denied, setDenied] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setDenied(false);
    if (!hasPermission) requestPermission().then((ok) => setDenied(!ok));
  }, [visible, hasPermission, requestPermission]);

  const onCode = useCallback(
    (codes: { value?: string }[]) => {
      const text = codes[0]?.value?.trim();
      if (text) onScanned(text);
    },
    [onScanned],
  );
  const codeScanner = useCodeScanner({ codeTypes: ['qr'], onCodeScanned: onCode });

  const live = hasPermission && device != null && !denied;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <View style={styles.screen}>
        {live ? (
          <Camera
            style={StyleSheet.absoluteFill}
            device={device}
            isActive={visible}
            codeScanner={codeScanner}
            onError={() => setDenied(true)}
          />
        ) : (
          <View style={[StyleSheet.absoluteFill, styles.center]}>
            <Text style={[type.sm, { color: '#fff', textAlign: 'center', paddingHorizontal: 32 }]}>
              {denied ? 'Camera access is off. Turn it on in Settings, then try again.' : 'Waiting for the camera…'}
            </Text>
            {denied ? (
              <Button label="Open settings" variant="soft" style={{ marginTop: 14 }} onPress={() => Linking.openSettings()} />
            ) : null}
          </View>
        )}

        {/* Dim the edges so the aim square reads, keep the middle clear. */}
        <View pointerEvents="none" style={styles.shadeTop} />
        <View pointerEvents="none" style={styles.shadeBottom} />

        <View style={styles.top} pointerEvents="box-none">
          <View style={styles.topRow}>
            <Text style={[type.h2, { color: '#fff', flexShrink: 1 }]}>Scan a crew code</Text>
            <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close the scanner" hitSlop={14} testID="scan-close">
              <Icon name="close" size={28} color="#fff" />
            </Pressable>
          </View>
          <Text style={[type.sm, { color: 'rgba(255,255,255,0.8)', marginTop: 6 }]}>
            Point the camera at the invitation QR
          </Text>
        </View>

        <View style={styles.aimWrap} pointerEvents="none">
          <View style={styles.aim} />
        </View>

        <View style={[styles.bottom, { backgroundColor: colors.bg }]} pointerEvents="box-none">
          <Button label="Cancel" variant="soft" onPress={onClose} accessibilityLabel="Close the scanner" />
        </View>
      </View>
    </Modal>
  );
}

const AIM = 240;

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#05070b' },
  center: { alignItems: 'center', justifyContent: 'center' },
  shadeTop: { position: 'absolute', top: 0, left: 0, right: 0, height: 150, backgroundColor: 'rgba(0,0,0,0.55)' },
  shadeBottom: { position: 'absolute', bottom: 0, left: 0, right: 0, height: 190, backgroundColor: 'rgba(0,0,0,0.55)' },
  top: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    paddingTop: 48,
    paddingHorizontal: 24,
  },
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  aimWrap: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center' },
  aim: { width: AIM, height: AIM, borderWidth: 3, borderColor: '#fff', borderRadius: 18 },
  bottom: { position: 'absolute', bottom: 0, left: 0, right: 0, paddingHorizontal: 20, paddingTop: 18, paddingBottom: 40, borderTopLeftRadius: 22, borderTopRightRadius: 22 },
});
