/**
 * One-shot crew notice, shown in the live status plate (the same slot as a
 * crew signal) — e.g. "<name> ∙ left the ride". Auto-clears after a few seconds.
 */
import { create } from 'zustand';

export interface CrewNotice {
  name: string;
  label: string;
  until: number;
}

interface CrewNoticeState {
  notice: CrewNotice | null;
  show: (name: string, label: string) => void;
  clear: () => void;
}

const NOTICE_MS = 6000;
let timer: ReturnType<typeof setTimeout> | null = null;

export const useCrewNoticeStore = create<CrewNoticeState>((set) => ({
  notice: null,
  show: (name, label) => {
    if (timer) clearTimeout(timer);
    set({ notice: { name, label, until: Date.now() + NOTICE_MS } });
    timer = setTimeout(() => set({ notice: null }), NOTICE_MS);
  },
  clear: () => {
    if (timer) clearTimeout(timer);
    timer = null;
    set({ notice: null });
  },
}));
