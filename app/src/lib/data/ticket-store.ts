import { useSyncExternalStore } from 'react';

// A counter other screens bump when a ticket was raised or its status changed, so the Support list asks again when it
// comes back into view. Nothing about a ticket is kept here (M0 decision 5: nothing on the device). Emptied at sign-out.
type Listener = () => void;
const listeners = new Set<Listener>();
let version = 0;
const emit = () => {
  version += 1;
  for (const l of listeners) l();
};

export const ticketStore = {
  bump: emit,
  clear: emit,
  subscribe(l: Listener) {
    listeners.add(l);
    return () => listeners.delete(l);
  },
};

export const useTicketVersion = () => useSyncExternalStore(ticketStore.subscribe, () => version);
