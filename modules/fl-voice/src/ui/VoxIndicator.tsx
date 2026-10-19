/**
 * VOX speaking indicator — Person D.
 * Avatar ring highlight driven by LIVE voxStore state (V3): the ring shows
 * when this rider's voice_active=true. The auto/manual mic toggle lives in
 * VoxOverlay (session-level); this component is a pure per-rider indicator.
 */

import React, { useSyncExternalStore } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { WeRideColors } from '@app/theme/theme';
import { voxStore, VoxStore } from '../vox/voxStore';

interface Props {
  riderId: string;
  /** Injectable for tests; defaults to the app singleton. */
  store?: VoxStore;
  testID?: string;
}

export default function VoxIndicator({ riderId, store = voxStore, testID }: Props) {
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot);
  const speaking = snapshot.speakingPeerIds.includes(riderId);

  return (
    <View style={styles.container} testID={testID ?? `vox-indicator-${riderId}`}>
      <View style={[styles.avatar, speaking && styles.speaking]}>
        <Text style={styles.icon}>👤</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { alignItems: 'center' },
  avatar: { padding: 4, borderWidth: 3, borderColor: 'transparent', borderRadius: 999 },
  speaking: { borderColor: WeRideColors.voxActive },
  icon: { fontSize: 32 },
});
