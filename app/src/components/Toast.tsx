/**
 * Toast — single toast item (spec §3.3.3, §5.7), drawn as the demo's compact
 * road-sign Plate: info -> black, warn -> yellow, error -> red, success -> green.
 * Plate colours are fixed road-sign colours (same in every theme).
 * toastSlide animation: translateY -30 -> 0, opacity 0 -> 1, spring (native).
 * Tap anywhere on the toast (44pt+ target) to dismiss; auto-dismiss after 2600ms.
 *
 * Haptics: fired ONCE when a toast appears (keyed on the toast id, never on
 * re-render): success -> 'success', warn -> 'warning', error -> 'error'.
 * A caller that already gave stronger feedback for its own message (the SOS
 * confirmation) can mute that one with `muteToastHaptic(message)`.
 */
import React, { useEffect, useRef } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';
import type { PlateTone } from '../theme/palettes';
import { Plates } from '../theme/palettes';
import { ToastItem } from '../store/toastStore';
import { haptic, HapticKind, Icon, Motion, Plate, PressableScale, useReducedMotion } from '../ui';
import { WeRideFonts } from '../theme/theme';

const AUTO_DISMISS_MS = 2600;
const MUTE_TTL_MS = 3000;

/** Plate tone per toast kind (demo `toast({ c })`). */
export const TOAST_TONE: Record<ToastItem['variant'], PlateTone> = {
  info: 'black',
  warn: 'yellow',
  error: 'red',
  success: 'green',
};

/** Plate icon per toast kind (demo `toast({ ic })`). */
export const TOAST_ICON = {
  info: 'check',
  warn: 'warn',
  error: 'close',
  success: 'check',
} as const;

const VARIANT_HAPTIC: Record<ToastItem['variant'], HapticKind> = {
  info: 'select',
  success: 'success',
  warn: 'warning',
  error: 'error',
};

const muted = new Map<string, number>();

/** Skip the variant haptic for the next toast with exactly this message. */
export function muteToastHaptic(message: string): void {
  muted.set(message, Date.now() + MUTE_TTL_MS);
}

function consumeMute(message: string): boolean {
  const until = muted.get(message);
  if (until === undefined) return false;
  muted.delete(message);
  return until >= Date.now();
}

export default function Toast({ toast, onDismiss }: { toast: ToastItem; onDismiss: (id: number) => void }) {
  const anim = useRef(new Animated.Value(0)).current;
  const reduced = useReducedMotion();
  const hapticFor = useRef<number | null>(null);
  // Per-call fixed tone (per-signal colours) overrides the variant map;
  // the demo `toast({ c })` behaviour.
  const tone: PlateTone = toast.tone ?? TOAST_TONE[toast.variant];
  const p = Plates[tone];

  // Once per toast: the id guard keeps re-renders (and effect re-runs) silent.
  useEffect(() => {
    if (hapticFor.current === toast.id) return;
    hapticFor.current = toast.id;
    if (!consumeMute(toast.message)) haptic(VARIANT_HAPTIC[toast.variant]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [toast.id]);

  useEffect(() => {
    const entry = Animated.timing(anim, {
      toValue: 1,
      duration: reduced ? 0 : Motion.navigation.openMs,
      easing: Motion.navigation.easing,
      useNativeDriver: true,
    });
    entry.start();
    const timer = setTimeout(() => onDismiss(toast.id), AUTO_DISMISS_MS);
    return () => {
      entry.stop();
      clearTimeout(timer);
    };
  }, [anim, toast.id, onDismiss, reduced]);

  return (
    <Animated.View
      accessibilityLiveRegion="polite"
      style={[
        styles.toast,
        {
          opacity: anim,
          transform: [{
            translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [-30, 0] }),
          }],
        },
      ]}
    >
      <PressableScale
        style={styles.press}
        scaleTo={0.98}
        haptic={false}
        onPress={() => onDismiss(toast.id)}
        accessibilityRole="button"
        accessibilityLabel={`Dismiss notification: ${toast.message}${toast.subtitle ? `. ${toast.subtitle}` : ''}`}
      >
        {/* Toast content is deliberately the demo's plain markup (demo `.toast .plate .pt/.ps`,
          padding 11/16, radius 16, icon 24, title 15.5/800, subtitle 13.5):
          NOT Plate — the Plate's compact text column collapsed to zero width on
          Android (the empty-pill bug; fine everywhere the parent sizes it). */}
        <View
          accessible
          accessibilityLiveRegion="polite"
          accessibilityRole={toast.variant === 'error' || toast.variant === 'warn' ? 'alert' : 'none'}
          accessibilityLabel={toast.message}
          style={[{ flexDirection: 'row', alignItems: 'center', backgroundColor: p.bg, borderWidth: 2, borderColor: p.rim, borderRadius: 16, paddingVertical: 11, paddingHorizontal: 16, gap: 12, maxWidth: '100%' }]}
          testID="toast-plate"
        >
          <Icon name={TOAST_ICON[toast.variant]} size={24} color={p.fg} />
          <View style={{ flexShrink: 1 }}>
            <Text numberOfLines={2} style={{ fontSize: 15.5, lineHeight: 19, fontFamily: WeRideFonts.extraBold, letterSpacing: -0.08, color: p.fg }}>
              {toast.message}
            </Text>
            {toast.subtitle ? <Text numberOfLines={2} style={{ fontSize: 13.5, lineHeight: 15.5, fontFamily: WeRideFonts.medium, color: p.fg, opacity: 0.85 }}>{toast.subtitle}</Text> : null}
          </View>
        </View>
      </PressableScale>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  toast: { maxWidth: '100%' },
  press: { minHeight: 44 },
});
