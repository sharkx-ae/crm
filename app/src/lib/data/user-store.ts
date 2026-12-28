import { useSyncExternalStore } from 'react';
import type { UserSummary } from '../../contracts/auth.ts';

// The person whose actions sheet or confirm sheet is open (M17 S1, M19 S2): a link never carries a name or an email. In memory only; emptied when the client project changes and at sign-out (store-registry.ts).
export type UserTarget = {
  /** Null for a manager (Team). */
  projectId: string | null;
  user: UserSummary;
};
type Listener = () => void;
const listeners = new Set<Listener>();
let target: UserTarget | null = null;
const emit = () => {
  for (const l of listeners) l();
};

export const userStore = {
  set(next: UserTarget | null) {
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

export const useUserStore = () => useSyncExternalStore(userStore.subscribe, () => target);
