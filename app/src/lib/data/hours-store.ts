import { useSyncExternalStore } from 'react';

// What the time sheet and the time zone sheet are choosing for the Business hours form (M17 S4). In memory only; emptied when the client project changes and at sign-out (store-registry.ts).
export type HoursPick = {
  projectId: string;
  kind: string;
  value: string;
  onPick: (value: string) => void;
};
type Listener = () => void;
const listeners = new Set<Listener>();
let target: HoursPick | null = null;
const emit = () => {
  for (const l of listeners) l();
};

export const hoursStore = {
  set(next: HoursPick | null) {
    target = next;
    emit();
  },
  get: () => target,
  clear() {
    target = null;
    emit();
  },
  subscribe(l: Listener) {
    listeners.add(l);
    return () => listeners.delete(l);
  },
};

export const useHoursStore = () => useSyncExternalStore(hoursStore.subscribe, () => target);
