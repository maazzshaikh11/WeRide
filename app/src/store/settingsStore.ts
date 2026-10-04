/**
 * Settings store — device-local preferences (presentation state).
 * Units genuinely reformat every distance/speed in the Ember UI;
 * hazardAlerts gates the Alerts subscription; crashDetection gates the
 * Live crash banner + (at tracking start) sensor use.
 */
import { create } from 'zustand';

export type Units = 'km' | 'mi';

interface SettingsState {
  units: Units;
  shareLocation: boolean;
  hazardAlerts: boolean;
  crashDetection: boolean;
  setUnits: (u: Units) => void;
  setShareLocation: (on: boolean) => void;
  setHazardAlerts: (on: boolean) => void;
  setCrashDetection: (on: boolean) => void;
}

export const useSettingsStore = create<SettingsState>((set) => ({
  units: 'km',
  shareLocation: true,
  hazardAlerts: true,
  crashDetection: true,
  setUnits: (units) => set({ units }),
  setShareLocation: (shareLocation) => set({ shareLocation }),
  setHazardAlerts: (hazardAlerts) => set({ hazardAlerts }),
  setCrashDetection: (crashDetection) => set({ crashDetection }),
}));
