import { useSyncExternalStore } from 'react';
import type { MappingTarget } from '../../contracts/leads.ts';
import type { Mapping } from '../integrations/setup.ts';

// The fields step (M16 S3) edits one mapping per form on one screen and picks the target of a question in a sheet that is
// its own route, so the two share this. In memory only (M0 decision 5): question names are the person's, never sent to a
// log, and the drafts are dropped when the screen closes, at sign-out and when the client project changes.
type Listener = () => void;
type Pick = { formId: string; question: string };
type State = { drafts: Record<string, Mapping>; pick: Pick | null };
const START: State = { drafts: {}, pick: null };
let state: State = START;
const listeners = new Set<Listener>();
const set = (next: State) => {
  state = next;
  for (const l of listeners) l();
};

export const setupStore = {
  get: () => state,
  /** The stored mappings, as the starting drafts. */
  load: (drafts: Record<string, Mapping>) => set({ drafts, pick: null }),
  /** Which question the target sheet is about. */
  choose: (pick: Pick | null) => set({ ...state, pick }),
  setTarget(formId: string, question: string, target: MappingTarget) {
    set({
      ...state,
      drafts: { ...state.drafts, [formId]: { ...state.drafts[formId], [question]: target } },
    });
  },
  clear: () => set(START),
  subscribe(l: Listener) {
    listeners.add(l);
    return () => listeners.delete(l);
  },
};

export const useSetup = () => useSyncExternalStore(setupStore.subscribe, setupStore.get);
