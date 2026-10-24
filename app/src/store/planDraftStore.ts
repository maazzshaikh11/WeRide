/**
 * The ride being planned across Plan > Where / Route / When / Done. Lives in a store (not route params) so
 * going back keeps the choices; `reset()` starts a fresh plan.
 */
import { create } from 'zustand';
import type { Place, RidingStyle } from '../models/domain';
import type { RouteAlternative } from '../models/routeResponse';
import { DEFAULT_TIME_MIN, clampTime, nextSlotMin } from '../utils/planWhen';

export interface PlanStop {
  id: string;
  label: string;
  lat: number;
  lng: number;
  icon: string;
}

export interface PlanDraft {
  crewId: string | null;
  /** The rider picked a crew (or Solo) themselves, so PlanWhen must not re-apply its default. */
  crewTouched: boolean;
  /** null until chosen: the Route step then uses the rider's current position. */
  start: Place | null;
  destination: Place | null;
  /** Every option the server returned for start → destination (so Back keeps them). */
  options: RouteAlternative[];
  chosenOption: number;
  /** The chosen option (null until the Route step is done). */
  route: RouteAlternative | null;
  /** 0 = today, 1 = tomorrow, … */
  dayOffset: number;
  /** Roll-out time, minutes after midnight. */
  timeMin: number;
  invitees: string[];
  /** Riders added by name (not from a crew): they get an invitation to approve. */
  addedMembers: { uid: string; name: string }[];
  pace: RidingStyle;
  stops: PlanStop[];
}

interface PlanDraftActions {
  setCrew: (crewId: string | null, invitees: string[], touched?: boolean) => void;
  setStart: (start: Place | null) => void;
  setDestination: (destination: Place | null) => void;
  setOptions: (options: RouteAlternative[], chosen?: number) => void;
  chooseOption: (index: number) => void;
  setDay: (dayOffset: number) => void;
  stepTime: (deltaMin: number) => void;
  toggleInvitee: (uid: string) => void;
  /** Adds a rider by name (or removes one that was added). */
  toggleAddedMember: (uid: string, name: string) => void;
  setPace: (pace: RidingStyle) => void;
  /** Add a stop (searched place) or replace one with the same id. */
  addStop: (stop: PlanStop) => void;
  removeStop: (id: string) => void;
  reset: () => void;
  /** Start a new plan already pointing at a destination (Where next? chips). */
  prefill: (destination: Place) => void;
}

export const INITIAL_DRAFT: PlanDraft = {
  crewId: null,
  crewTouched: false,
  start: null,
  destination: null,
  options: [],
  chosenOption: 0,
  route: null,
  dayOffset: 1,
  timeMin: DEFAULT_TIME_MIN,
  invitees: [],
  addedMembers: [],
  pace: 'Steady',
  stops: [],
};

export const usePlanDraftStore = create<PlanDraft & PlanDraftActions>((set) => ({
  ...INITIAL_DRAFT,
  setCrew: (crewId, invitees, touched = true) => set({ crewId, invitees, crewTouched: touched }),
  // A different start or destination invalidates the routes and the stops found along them.
  setStart: (start) => set({ start, options: [], route: null, chosenOption: 0, stops: [] }),
  setDestination: (destination) => set({ destination, options: [], route: null, chosenOption: 0, stops: [] }),
  setOptions: (options, chosen = 0) => set({ options, chosenOption: chosen, route: options[chosen] ?? null }),
  chooseOption: (index) =>
    set((s) => (s.options[index] ? { chosenOption: index, route: s.options[index], stops: [] } : s)),
  setDay: (dayOffset) =>
    // Picking Today with a time that already passed (e.g. the 6:30 AM default
    // opened at noon) snaps forward to the next roll-out slot so the rider can
    // start now; a later time they already chose is kept.
    set((s) => (dayOffset === 0 ? { dayOffset, timeMin: Math.max(s.timeMin, nextSlotMin(new Date())) } : { dayOffset })),
  stepTime: (deltaMin) => set((s) => ({ timeMin: clampTime(s.timeMin + deltaMin) })),
  toggleInvitee: (uid) => set((s) => ({ invitees: s.invitees.includes(uid) ? s.invitees.filter((u) => u !== uid) : [...s.invitees, uid] })),
  toggleAddedMember: (uid, name) =>
    set((s) => ({
      addedMembers: s.addedMembers.some((m) => m.uid === uid)
        ? s.addedMembers.filter((m) => m.uid !== uid)
        : [...s.addedMembers, { uid, name }],
    })),
  setPace: (pace) => set({ pace }),
  addStop: (stop) => set((s) => ({ stops: [...s.stops.filter((x) => x.id !== stop.id), stop] })),
  removeStop: (id) => set((s) => ({ stops: s.stops.filter((x) => x.id !== id) })),
  reset: () => set({ ...INITIAL_DRAFT }),
  prefill: (destination) => set({ ...INITIAL_DRAFT, destination }),
}));
