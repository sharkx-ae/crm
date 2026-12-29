import { useSyncExternalStore } from 'react';
import type { InboxNumber } from '../../contracts/inbox.ts';

// The WhatsApp number the Inbox is filtered by (M10 S2), and the numbers the sheet lists. The Inbox tab loads the
// numbers (from the unread summary) and the sheet, a separate route, reads them here. In memory only: it resets when
// the client project changes (M10 S8) and at sign-out.
type Listener = () => void;
const listeners = new Set<Listener>();
let numbers: InboxNumber[] = [];
let chosen: string | null = null;
const emit = () => {
  for (const l of listeners) l();
};

export const numberFilter = {
  numbers: () => numbers,
  chosen: () => chosen,
  setNumbers(list: InboxNumber[]) {
    numbers = list;
    emit();
  },
  choose(id: string | null) {
    if (id !== chosen) {
      chosen = id;
      emit();
    }
  },
  clear() {
    numbers = [];
    chosen = null;
    emit();
  },
  subscribe(l: Listener) {
    listeners.add(l);
    return () => listeners.delete(l);
  },
};

export const useNumbers = () => useSyncExternalStore(numberFilter.subscribe, numberFilter.numbers);
export const useChosenNumber = () =>
  useSyncExternalStore(numberFilter.subscribe, numberFilter.chosen);
