import { useSyncExternalStore } from 'react';
import { type ConnectionFilter, NO_CONNECTION_FILTER } from '../integrations/cards.ts';
import { setupStore } from './setup-store.ts';

// What the connectors screens share (M16 S1): a counter other screens bump when a connection was taken apart or a
// number deleted, so the lists ask again when they come back into view; and what the staff Connections list is
// showing (its tab and filters), which a filter sheet changes from its own route. In memory only (M0 decision 5): no
// lead, no key and no token is kept here. Emptied at sign-out and when the client project changes.
type Listener = () => void;
type State = { version: number; attention: 'needs' | 'all'; filter: ConnectionFilter };
const START: State = { version: 0, attention: 'needs', filter: NO_CONNECTION_FILTER };
let state: State = START;
const listeners = new Set<Listener>();
const set = (patch: Partial<State>) => {
  state = { ...state, ...patch };
  for (const l of listeners) l();
};

export const integrationsStore = {
  get: () => state,
  /** Something changed that the lists show: they ask again. */
  bump: () => set({ version: state.version + 1 }),
  setAttention: (attention: 'needs' | 'all') => set({ attention }),
  setFilter: (filter: ConnectionFilter) => set({ filter }),
  /** Another client project: the lists ask again and a half-edited mapping goes, but the Connections tab and filters stay,
   * because that list is about every client project (M23-32). */
  forProjectChange: () => {
    setupStore.clear(); // a half-edited mapping is not carried to another client project
    set({ version: state.version + 1 });
  },
  /** Sign-out: everything, including the tab and filters. */
  clear: () => {
    setupStore.clear(); // a half-edited mapping is not carried to the next person
    set({ ...START, version: state.version + 1 });
  },
  subscribe(l: Listener) {
    listeners.add(l);
    return () => listeners.delete(l);
  },
};

export const useIntegrations = () =>
  useSyncExternalStore(integrationsStore.subscribe, integrationsStore.get);
