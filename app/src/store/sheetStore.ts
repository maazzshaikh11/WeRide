/**
 * Sheet store — how many bottom sheets are on screen.
 * The Garage tab bar floats above the screens, so without this it paints over
 * every sheet and its scrim; GarageTabBar hides itself while a sheet is open.
 */
import { create } from 'zustand';

interface SheetState {
  open: number;
  /** +1 when a sheet is on screen, -1 when it leaves. */
  mark: (delta: 1 | -1) => void;
}

export const useSheetStore = create<SheetState>((set) => ({
  open: 0,
  mark: (delta) => set((s) => ({ open: Math.max(0, s.open + delta) })),
}));
