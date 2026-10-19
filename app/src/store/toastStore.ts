/**
 * Toast store — global transient toast state (spec §5.7).
 * Variants: success (green plate), error (red), warn (yellow), info (black).
 * Auto-dismiss handled by ToastContainer.
 */
import { create } from 'zustand';
import type { PlateTone } from '../theme/palettes';

export type ToastVariant = 'success' | 'error' | 'warn' | 'info';

export interface ToastItem {
  id: number;
  message: string;
  variant: ToastVariant;
  /** Second line under the message (demo `toast({ s })`); omitted for bare pills. */
  subtitle?: string;
  /**
   * Fixed road-sign tone (demo `toast({ c })`), e.g. the per-signal colours in
   * the Tell-the-crew sheet; defaults to the variant's tone in Toast.tsx.
   */
  tone?: PlateTone;
}

interface ToastState {
  toasts: ToastItem[];
  push: (message: string, variant?: ToastVariant, subtitle?: string, tone?: PlateTone) => void;
  dismiss: (id: number) => void;
}

/** The demo never stacks more than three toasts. */
const MAX_TOASTS = 3;

let nextId = 1;

export const useToastStore = create<ToastState>((set) => ({
  toasts: [],
  push: (message, variant = 'success', subtitle, tone) => {
    const id = nextId++;
    set((state) => ({ toasts: [...state.toasts, { id, message, variant, subtitle, tone }].slice(-MAX_TOASTS) }));
  },
  dismiss: (id) => {
    set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) }));
  },
}));

/** Convenience hook (spec file plan: hooks/useToast.ts). */
export function useToast() {
  return useToastStore((s) => s.push);
}