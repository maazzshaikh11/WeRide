/**
 * Alert-dot store — tracks whether fresh hazard clusters arrived since the
 * rider last opened Alerts. Presentation state only; cluster data itself
 * comes from Person B's subscribeToHazardClusters.
 */
import { create } from 'zustand';

interface AlertDotState {
  hasNew: boolean;
  knownIds: string[];
  /** Report the current cluster id set; unseen ids raise the dot. */
  report: (ids: string[]) => void;
  /** Clear the dot (called when Alerts is opened). */
  markSeen: () => void;
  reset: () => void;
}

export const useAlertDotStore = create<AlertDotState>((set) => ({
  hasNew: false,
  knownIds: [],
  report: (ids) =>
    set((s) => {
      const fresh = ids.filter((id) => !s.knownIds.includes(id));
      return { knownIds: ids, hasNew: s.hasNew || fresh.length > 0 };
    }),
  markSeen: () => set({ hasNew: false }),
  reset: () => set({ hasNew: false, knownIds: [] }),
}));
