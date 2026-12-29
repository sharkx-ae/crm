import { useSyncExternalStore } from 'react';
import type { LeadDetail } from '../../contracts/leads.ts';

// The lead the person is looking at, shared between the detail screen and its sheets (mark, assign, note), which are
// separate routes. In memory only (M0 decision 5); emptied at sign-out. `version` moves on every change so the list
// behind the detail can refresh when it comes back into view.
type Listener = () => void;
const leads = new Map<string, LeadDetail>();
const listeners = new Set<Listener>();
let version = 0;
const gone = new Set<string>(); // deleted here (M24 S8): never put back by a late answer
let life = 0; // moves at clear(): what was asked before it belongs to another client project or session

// `changed` = a change the list behind should hear about (a mark, an assign); loading a detail is not one.
const emit = (changed = true) => {
  if (changed) version += 1;
  for (const l of listeners) l();
};

export const leadStore = {
  get: (id: string) => leads.get(id),
  set(id: string, detail: LeadDetail) {
    if (gone.has(id)) return;
    leads.set(id, detail);
    emit(false);
  },
  /** A change made by a sheet: replace the lead row inside the stored detail. */
  patch(id: string, lead: LeadDetail['lead']) {
    const cur = leads.get(id);
    // Merge: the assign route answers with the client row, which lacks what staff also see (R18 fields).
    if (cur) leads.set(id, { ...cur, lead: { ...cur.lead, ...lead } } as LeadDetail);
    emit();
  },
  /** A lead was created or changed elsewhere (a chat marked as a lead): the Leads list reloads when it is next shown. */
  touch() {
    emit();
  },
  /** The lead was deleted: its page closes and the lists reload (M24 S8). */
  deleted(id: string) {
    gone.add(id);
    leads.delete(id);
    emit();
  },
  isDeleted: (id: string) => gone.has(id),
  epoch: () => life,
  clear() {
    life += 1;
    gone.clear();
    leads.clear();
    emit();
  },
  subscribe(l: Listener) {
    listeners.add(l);
    return () => listeners.delete(l);
  },
  version: () => version,
};

/** Notes of a lead change from a sheet: the detail reloads them when this moves. */
let notesVersion = 0;
export const notesStore = {
  bump() {
    notesVersion += 1;
    for (const l of listeners) l();
  },
  version: () => notesVersion,
};
export const useNotesVersion = () => useSyncExternalStore(leadStore.subscribe, notesStore.version);

export const useStoredLead = (id: string) =>
  useSyncExternalStore(leadStore.subscribe, () => leadStore.get(id));
export const useLeadDeleted = (id: string) =>
  useSyncExternalStore(leadStore.subscribe, () => leadStore.isDeleted(id));
export const useLeadVersion = () => useSyncExternalStore(leadStore.subscribe, leadStore.version);
