/**
 * EmberToastStack — renders the real toastStore queue in Ember styling.
 * Same store as ToastContainer; used by the Ember screens.
 * Each toast auto-dismisses 3s after it appears (oldest first).
 */
import React, { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import { useToastStore } from '../../store/toastStore';
import EmberToast, { EmberToastVariant } from './EmberToast';

const MAP: Record<string, EmberToastVariant> = { success: 'success', error: 'error', warn: 'warn' };

export const TOAST_TTL_MS = 3000;

export default function EmberToastStack({ top = 64 }: { top?: number }) {
  const toasts = useToastStore((s) => s.toasts);
  const dismiss = useToastStore((s) => s.dismiss);

  useEffect(() => {
    if (toasts.length === 0) return;
    const oldest = toasts[0];
    const t = setTimeout(() => dismiss(oldest.id), TOAST_TTL_MS);
    return () => clearTimeout(t);
  }, [toasts, dismiss]);

  if (toasts.length === 0) return null;
  return (
    <View style={[styles.stack, { top }]} pointerEvents="box-none">
      {toasts.slice(-3).map((t) => (
        <EmberToast key={t.id} message={t.message} variant={MAP[t.variant] ?? 'success'} onDismiss={() => dismiss(t.id)} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { position: 'absolute', left: 20, right: 20, zIndex: 600, gap: 8 },
});
