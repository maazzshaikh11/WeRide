/**
 * Motion tokens + reduced-motion hook. Every animated primitive in src/ui reads
 * from here so timing feels like one system (and can be tuned in one place).
 *
 * Only opacity/transform are animated with the native driver, so animations
 * stay on the UI thread and never drop frames while JS is busy (the map and
 * tracking loop keep JS busy).
 */
import { useSyncExternalStore } from 'react';
import { AccessibilityInfo, Easing } from 'react-native';

export const Motion = {
  /** Press-in is quick so it feels attached to the finger; release eases back. */
  press: { inMs: 75, outMs: 135 },
  /** Scale a pressed control shrinks to. Cards move less than buttons. */
  scale: { control: 0.985, card: 0.99 },
  /** List/screen entrance. */
  enter: { durationMs: 180, distance: 5, staggerMs: 20, maxStaggered: 4 },
  navigation: { openMs: 210, closeMs: 170, tabMs: 150, offset: 18, easing: Easing.out(Easing.cubic) },
  sheet: { openMs: 240, closeMs: 190, settleMs: 210 },
  /** Spring used when something settles back (release, sheet snap). */
  spring: { friction: 7, tension: 160 },
  focus: { durationMs: 140 },
  shake: { stepMs: 55, distance: 6 },
} as const;

/**
 * True when the OS "reduce motion" setting is on. Decorative motion must be
 * skipped (state changes still happen — just without the movement).
 */
let reduced = false;
const listeners = new Set<() => void>();
let stopListening: (() => void) | undefined;

function updateReducedMotion(enabled: boolean) {
  if (reduced === enabled) return;
  reduced = enabled;
  for (const listener of listeners) listener();
}

function subscribeReducedMotion(listener: () => void) {
  listeners.add(listener);
  if (listeners.size === 1) {
    let active = true;
    let changed = false;
    const subscription = AccessibilityInfo.addEventListener?.('reduceMotionChanged', (enabled) => {
      changed = true;
      updateReducedMotion(enabled);
    });
    void Promise.resolve(AccessibilityInfo.isReduceMotionEnabled?.())
      .then((enabled) => {
        if (active && !changed && typeof enabled === 'boolean') updateReducedMotion(enabled);
      })
      .catch(() => undefined);
    stopListening = () => {
      active = false;
      subscription?.remove();
    };
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      stopListening?.();
      stopListening = undefined;
    }
  };
}

const reducedMotionSnapshot = () => reduced;

export function useReducedMotion(): boolean {
  return useSyncExternalStore(subscribeReducedMotion, reducedMotionSnapshot);
}
