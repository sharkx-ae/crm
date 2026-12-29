import { useSyncExternalStore } from 'react';

// What the day sheet and the time sheet are choosing for the Edit lead screen (M24 S8). In memory only; emptied when the
// client project changes and at sign-out (store-registry.ts).
export type AppointmentPick = {
  projectId: string;
  part: 'day' | 'time';
  /** "2026-12-01" or "09:30", or what the sheet opens on when nothing is chosen yet. */
  value: string;
  onPick: (value: string) => void;
};
type Listener = () => void;
const listeners = new Set<Listener>();
let target: AppointmentPick | null = null;
const emit = () => {
  for (const l of listeners) l();
};

export const appointmentStore = {
  set(next: AppointmentPick | null) {
    target = next;
    emit();
  },
  clear() {
    target = null;
    emit();
  },
  subscribe(l: Listener) {
    listeners.add(l);
    return () => listeners.delete(l);
  },
};

export const useAppointmentPick = () =>
  useSyncExternalStore(appointmentStore.subscribe, () => target);
