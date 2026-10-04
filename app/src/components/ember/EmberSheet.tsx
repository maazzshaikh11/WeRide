/**
 * EmberSheet — Ember bottom sheet (prototype .sheet + .scrim).
 * Modal-based: dimmed scrim, slide-up panel with grab handle.
 * Slide 320ms / scrim fade 240ms per the prototype.
 */
import React, { useEffect, useRef } from 'react';
import {
  Animated,
  Modal,
  Pressable,
  StyleSheet,
  View,
  StyleProp,
  ViewStyle,
} from 'react-native';
import { EmberColors, EmberMotion } from '../../theme/ember';

interface Props {
  visible: boolean;
  onClose: () => void;
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}

export default function EmberSheet({ visible, onClose, children, style }: Props) {
  const slide = useRef(new Animated.Value(1)).current;
  const fade = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (visible) {
      slide.setValue(1);
      fade.setValue(0);
      Animated.parallel([
        Animated.timing(slide, {
          toValue: 0,
          duration: EmberMotion.sheet,
          useNativeDriver: true,
          easing: (t: number) => 1 - Math.pow(1 - t, 3),
        }),
        Animated.timing(fade, {
          toValue: 1,
          duration: EmberMotion.scrim,
          useNativeDriver: true,
          easing: (t: number) => t,
        }),
      ]).start();
    }
  }, [visible, slide, fade]);

  if (!visible) return null;

  return (
    <Modal visible transparent animationType="none" onRequestClose={onClose}>
      <Animated.View style={[styles.scrim, { opacity: fade }]}>
        <Pressable style={styles.scrimPress} onPress={onClose} accessibilityLabel="Close sheet" />
      </Animated.View>
      <View style={styles.anchor} pointerEvents="box-none">
        <Animated.View
          style={[styles.sheet, { transform: [{ translateY: slide.interpolate({ inputRange: [0, 1], outputRange: [0, 600] }) }] }, style]}
        >
          <View style={styles.grab} />
          {children}
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(3,5,8,0.6)',
  },
  scrimPress: { flex: 1 },
  anchor: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: EmberColors.bg1,
    borderWidth: 1,
    borderBottomWidth: 0,
    borderColor: EmberColors.hair2,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 30,
    maxHeight: '86%',
  },
  grab: {
    width: 44,
    height: 5,
    borderRadius: 3,
    backgroundColor: EmberColors.hair2,
    alignSelf: 'center',
    marginBottom: 14,
  },
});
