/**
 * Emergency-contacts store — device-local list (presentation state).
 * STUB: no backend collection exists for emergency contacts
 * (missing: users/{uid}.emergency_contacts or a contacts endpoint) —
 * contacts persist on-device only until one lands.
 */
import { create } from 'zustand';

export interface EmergencyContact {
  id: string;
  name: string;
  phone: string;
  channels: string[];
}

interface EmergencyContactsState {
  contacts: EmergencyContact[];
  addContact: (c: Omit<EmergencyContact, 'id'>) => void;
  removeContact: (id: string) => void;
}

let nextId = 1;

export const useEmergencyContactsStore = create<EmergencyContactsState>((set) => ({
  contacts: [],
  addContact: (c) =>
    set((s) => ({ contacts: [...s.contacts, { ...c, id: `local-${nextId++}` }] })),
  removeContact: (id) => set((s) => ({ contacts: s.contacts.filter((c) => c.id !== id) })),
}));
