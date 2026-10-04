/**
 * SosCountdownModal — Ember SOS countdown (prototype #sosModal center-modal).
 * "SOS ARMED" pill, danger title, 88px countdown, live-location explainer,
 * and a SlideToCancel bar. Ticks every tickMs (default 1000ms); reaching
 * zero fires onDone. Slide-to-cancel fires onCancel and stops the countdown.
 */
import React, { useEffect, useState } from 'react';
import { Animated, Modal, StyleSheet, Text, View } from 'react-native';
import { EmberColors, EmberFonts, EmberRadius } from '../../theme/ember';
import SlideToCancel from './SlideToCancel';

interface Props {
  visible: boolean;
  contactCount: number;
  onDone: () => void;
  onCancel: () => void;
  from?: number;
  tickMs?: number;
}

export default function SosCountdownModal({
  visible,
  contactCount,
  onDone,
  onCancel,
  from = 10,
  tickMs = 1000,
}: Props) {
  const [remaining, setRemaining] = useState(from);
  const scale = useRefScale();

  useEffect(() => {
    if (visible) setRemaining(from);
  }, [visible, from]);

  useEffect(() => {
    if (!visible) return;
    if (remaining <= 0) {
      onDone();
      return;
    }
    const t = setTimeout(() => setRemaining((r) => r - 1), tickMs);
    return () => clearTimeout(t);
  }, [visible, remaining, tickMs, onDone]);

  if (!visible) return null;

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onCancel}>
      <View style={styles.overlay}>
        <Animated.View style={[styles.box, { transform: [{ scale }] }]}>
          <View style={styles.armedPill}>
            <View style={styles.armedDot} />
            <Text style={styles.armedText}>SOS ARMED</Text>
          </View>
          <Text style={styles.title}>Sending SOS in</Text>
          <Text style={styles.count}>{Math.max(0, remaining)}</Text>
          <Text style={styles.sub}>
            Your live location goes to your {contactCount} emergency contact
            {contactCount === 1 ? '' : 's'} and the crew.
          </Text>
          <View style={styles.cancelWrap}>
            <SlideToCancel onCancel={onCancel} />
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}

function useRefScale() {
  const ref = React.useRef(new Animated.Value(0.94)).current;
  React.useEffect(() => {
    Animated.timing(ref, {
      toValue: 1,
      duration: 260,
      useNativeDriver: true,
      easing: (t: number) => 1 - Math.pow(1 - t, 3),
    }).start();
  }, [ref]);
  return ref;
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(3,5,8,0.6)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 32,
  },
  box: {
    backgroundColor: EmberColors.bg2,
    borderWidth: 1,
    borderColor: 'rgba(255,59,92,0.5)',
    borderRadius: EmberRadius.xl,
    paddingVertical: 26,
    paddingHorizontal: 24,
    width: '100%',
    maxWidth: 340,
  },
  armedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'center',
    backgroundColor: EmberColors.dangerSoft,
    borderWidth: 1,
    borderColor: 'rgba(255,59,92,0.4)',
    borderRadius: EmberRadius.pill,
    paddingVertical: 6,
    paddingHorizontal: 11,
    marginBottom: 14,
  },
  armedDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: EmberColors.danger,
  },
  armedText: {
    fontFamily: EmberFonts.monoBold,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1.2,
    color: EmberColors.danger,
  },
  title: {
    fontFamily: EmberFonts.display,
    fontSize: 23,
    color: EmberColors.danger,
    textAlign: 'center',
  },
  count: {
    fontFamily: EmberFonts.display,
    fontSize: 88,
    lineHeight: 92,
    fontWeight: '700',
    color: EmberColors.danger,
    textAlign: 'center',
    fontVariant: ['tabular-nums'],
  },
  sub: {
    fontFamily: EmberFonts.ui,
    fontSize: 13.5,
    lineHeight: 21,
    color: EmberColors.t2,
    textAlign: 'center',
    marginVertical: 8,
  },
  cancelWrap: { marginTop: 14 },
});
