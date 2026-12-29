import { useSyncExternalStore } from 'react';
import type { LeadStatus } from '../../contracts/common.ts';
import type { PhoneContactSort } from '../contacts/view.ts';

// What the Contacts list, its filter sheet, the profile and the delete sheet share: they are separate routes (M15). In
// memory only; emptied when the client project changes and at sign-out (project-context.tsx).
export type ContactFilters = { q: string; status: LeadStatus | null; sort: PhoneContactSort };
export const NO_CONTACT_FILTERS: ContactFilters = { q: '', status: null, sort: 'activity' };

/** The person the delete sheet asks about. Kept here, not in the link: a link never carries a name. */
export type DeleteTarget = {
  id: string;
  projectId: string;
  name: string;
  /** The profile's other people, for where to go afterwards. */
  people: readonly { id: string }[];
};

type Listener = () => void;
const listeners = new Set<Listener>();
let filters = NO_CONTACT_FILTERS;
let total: number | null = null;
let version = 0;
let target: DeleteTarget | null = null;
let deletedId: string | null = null;
const emit = () => {
  for (const l of listeners) l();
};

export const contactStore = {
  setFilters(patch: Partial<ContactFilters>) {
    filters = { ...filters, ...patch };
    emit();
  },
  /** How many contacts the current filters give, for the sheet's button; null = not known (loading, or it failed). */
  setTotal(n: number | null) {
    if (n !== total) {
      total = n;
      emit();
    }
  },
  /** This person was deleted from the phone: the list and an open company profile ask again. */
  deleted(id: string) {
    deletedId = id;
    contactStore.bump();
  },
  /** Something about the contacts changed: the list asks again. */
  bump() {
    version += 1;
    emit();
  },
  askDelete(next: DeleteTarget | null) {
    target = next;
    emit();
  },
  clear() {
    filters = NO_CONTACT_FILTERS;
    total = null;
    target = null;
    deletedId = null;
    version += 1;
    emit();
  },
  subscribe(l: Listener) {
    listeners.add(l);
    return () => listeners.delete(l);
  },
};

export const useContactFilters = () => useSyncExternalStore(contactStore.subscribe, () => filters);
export const useContactTotal = () => useSyncExternalStore(contactStore.subscribe, () => total);
export const useContactVersion = () => useSyncExternalStore(contactStore.subscribe, () => version);
export const useDeletedContact = () =>
  useSyncExternalStore(contactStore.subscribe, () => deletedId);
export const useDeleteTarget = () => useSyncExternalStore(contactStore.subscribe, () => target);
