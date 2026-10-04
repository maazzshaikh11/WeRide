/**
 * HoldToConfirm — Ember hold-to-confirm SOS FAB (prototype .sosfab).
 * Press-and-hold for holdMs (default 900ms, per the prototype) to confirm;
 * releasing early cancels. A ring brightens while holding.
 */
import React, { useEffect, useRef, useState } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { EmberColors, EmberFonts } from '../../theme/ember';

interface Props {
  onHoldComplete: () => void;
  holdMs?: number;
  disabled?: boolean;
  label?: string;
  size?: number;
}

export default function HoldToConfirm({
  onHoldComplete,
  holdMs = 900,
  disabled = false,
  label = 'SOS',
  size = 66,
}: Props) {
  const progress = useRef(new Animated.Value(0)).current;
  const [holding, setHolding] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const cancelHold = () => {
    setHolding(false);
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    Animated.timing(progress, {
      toValue: 0,
      duration: 150,
      useNativeDriver: false,
      easing: (t: number) => t,
    }).start();
  };

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const startHold = () => {
    if (disabled) return;
    setHolding(true);
    Animated.timing(progress, {
      toValue: 1,
      duration: holdMs,
      useNativeDriver: false,
      easing: (t: number) => t,
    }).start();
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      setHolding(false);
      onHoldComplete();
    }, holdMs);
  };

  const ringOpacity = progress.interpolate({ inputRange: [0, 1], outputRange: [0, 1] });
  const ringScale = progress.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1.25] });

  return (
    <Pressable
      onPressIn={startHold}
      onPressOut={cancelHold}
      disabled={disabled}
      accessibilityLabel={`Hold to confirm ${label}`}
      accessibilityRole="button"
    >
      <View style={[styles.wrap, { width: size, height: size }]}>
        <Animated.View
          style={[
            styles.ring,
            {
              width: size,
              height: size,
              borderRadius: size / 2,
              opacity: ringOpacity,
              transform: [{ scale: ringScale }],
            },
          ]}
          pointerEvents="none"
        />
        <View
          style={[
            styles.fab,
            { width: size, height: size, borderRadius: size / 2 },
            holding && styles.fabHolding,
          ]}
        >
          <Text style={styles.label}>{label}</Text>
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'relative', justifyContent: 'center', alignItems: 'center' },
  ring: {
    position: 'absolute',
    borderWidth: 3,
    borderColor: EmberColors.danger,
  },
  fab: {
    backgroundColor: EmberColors.danger,
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: EmberColors.danger,
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.6,
    shadowRadius: 28,
    elevation: 8,
  },
  fabHolding: { transform: [{ scale: 0.94 }] },
  label: {
    fontFamily: EmberFonts.monoBold,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1,
    color: '#FFFFFF',
  },
});
