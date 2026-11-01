/**
 * ScanCodeSheet — join a crew by pointing the camera at an invitation QR.
 * The invite sheet encodes the plain join code (utils/qr.ts), so any QR/barcode
 * whose text sanitises to a valid code is accepted; the caller decides what to do.
 *
 * Uses a plain RN Modal, NOT the app Sheet: Android cannot paint a camera surface
 * inside a transform-animated parent (the preview stays black), and the Sheet
 * slides in with translateY.
 * shortcut: no slide animation and no drag-to-close; the ceiling is polish, the
 * upgrade is a non-animated sheet variant if one is ever added.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { Linking, Modal, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Camera, useCameraDevice, useCameraPermission, useCodeScanner } from 'react-native-vision-camera';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../theme/ThemeProvider';
import { Button, Icon } from '../ui';

export interface ScanCodeSheetProps {
  visible: boolean;
  onClose: () => void;
  onScanned: (text: string) => void;
}

export default function ScanCodeSheet({ visible, onClose, onScanned }: ScanCodeSheetProps) {
  const { colors, type } = useTheme();
  const insets = useSafeAreaInsets();
  const device = useCameraDevice('back');
  const { hasPermission, requestPermission } = useCameraPermission();
  const [denied, setDenied] = useState(false);
  const { width } = useWindowDimensions();
  const box = Math.min(width - 56, 320);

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

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <View style={[styles.backdrop, { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 16 }]}>
        <View style={styles.head}>
          <Text style={[type.h2, { color: '#fff' }]}>Scan a crew code</Text>
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close the scanner" hitSlop={12} testID="scan-close">
            <Icon name="close" size={26} color="#fff" />
          </Pressable>
        </View>
        <Text style={[type.sm, { color: 'rgba(255,255,255,0.75)', marginTop: 6 }]}>
          Point the camera at the invitation QR — you join the moment it is read.
        </Text>

        <View style={[styles.frame, { width: box, height: box, borderRadius: 22 }]}>
          {denied ? (
            <View style={styles.center}>
              <Text style={[type.sm, { color: '#fff', textAlign: 'center', paddingHorizontal: 18 }]}>
                Camera access is off. Turn it on in Settings, then try again.
              </Text>
              <Button label="Open settings" variant="soft" style={{ marginTop: 14 }} onPress={() => Linking.openSettings()} />
            </View>
          ) : !hasPermission || !device ? (
            <View style={styles.center}>
              <Text style={[type.sm, { color: '#fff' }]}>
                {device ? 'Waiting for camera permission…' : 'No camera on this phone.'}
              </Text>
            </View>
          ) : (
            <>
              <Camera
                style={StyleSheet.absoluteFill}
                device={device}
                isActive={visible}
                codeScanner={codeScanner}
                onError={() => setDenied(true)}
              />
              <View style={[styles.aim, { width: box * 0.62, height: box * 0.62 }]} pointerEvents="none" />
            </>
          )}
        </View>

        <Button label="Cancel" variant="soft" style={{ alignSelf: 'stretch', marginTop: 20 }} onPress={onClose} accessibilityLabel="Close the scanner" />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(6,8,12,0.96)', paddingHorizontal: 28, alignItems: 'center' },
  head: { alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  frame: { marginTop: 22, overflow: 'hidden', backgroundColor: '#000' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  aim: { position: 'absolute', top: '19%', left: '19%', borderWidth: 3, borderColor: 'rgba(255,255,255,0.9)', borderRadius: 16 },
});
