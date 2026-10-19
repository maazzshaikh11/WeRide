/**
 * ToastContainer — global toast stack (spec §3.3.3, §5.7).
 * Rendered once on MapScreen; reads useToastStore.
 */
import React from 'react';
import { View, StyleSheet } from 'react-native';
import { useToastStore } from '../store/toastStore';
import Toast from './Toast';

interface Props {
  /** Offset from the top of the screen; callers pass the bottom edge of the header (+ banner). */
  top?: number;
  /**
   * Road screens (Live / Stop / Arrive) right-align the stack under the header
   * (demo road override: left 104, items end); everywhere else it stays centred.
   */
  align?: 'center' | 'end';
}

export default function ToastContainer({ top = 14, align = 'center' }: Props) {
  const toasts = useToastStore((s) => s.toasts);
  const dismiss = useToastStore((s) => s.dismiss);

  if (toasts.length === 0) return null;

  return (
    <View
      pointerEvents="box-none"
      style={[styles.container, align === 'end' && styles.end, { marginTop: top }]}
      testID="toast-container"
    >
      {toasts.map((t) => (
        <Toast key={t.id} toast={t} onDismiss={dismiss} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    left: 14,
    right: 14,
    // Above sheets (Sheet is 120): a toast must stay readable over RouteSheet.
    zIndex: 140,
    gap: 8,
    alignItems: 'center',
  },
  end: {
    left: 104,
    alignItems: 'flex-end',
  },
});