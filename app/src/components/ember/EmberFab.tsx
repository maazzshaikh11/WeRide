/**
 * EmberFab — Ember create-action FAB (prototype .fab).
 * 60px ember circle; press scale 0.92. Positioned by the parent screen.
 */
import React, { useRef } from 'react';
import { Animated, Pressable, StyleSheet, PressableProps, StyleProp, ViewStyle } from 'react-native';
import { EmberColors } from '../../theme/ember';

interface Props extends PressableProps {
  size?: number;
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}

export default function EmberFab({ size = 60, children, style, ...rest }: Props) {
  const scale = useRef(new Animated.Value(1)).current;

  const onPressIn = () => {
    Animated.timing(scale, { toValue: 0.92, duration: 150, useNativeDriver: true }).start();
  };
  const onPressOut = () => {
    Animated.timing(scale, { toValue: 1, duration: 150, useNativeDriver: true }).start();
  };

  return (
    <Pressable onPressIn={onPressIn} onPressOut={onPressOut} accessibilityRole="button" {...rest}>
      <Animated.View
        style={[
          styles.fab,
          { width: size, height: size, borderRadius: size / 2, transform: [{ scale }] },
          style,
        ]}
      >
        {children}
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fab: {
    backgroundColor: EmberColors.ember,
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: EmberColors.ember,
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.55,
    shadowRadius: 30,
    elevation: 8,
  },
});
