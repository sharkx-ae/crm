import { useSyncExternalStore } from 'react';

// The filters of the audit log, shared by the list and its sheet (M19 S3). In memory only; emptied when the client project changes and at sign-out (store-registry.ts).
export type AuditFilters = {
  userId?: string;
  action?: string;
  projectId?: string;
  /** Calendar days, YYYY-MM-DD, in the time zone named above the list. */
  from?: string;
  to?: string;
};
type Listener = () => void;
const listeners = new Set<Listener>();
let target: AuditFilters | null = null;
const emit = () => {
  for (const l of listeners) l();
};

export const auditStore = {
  set(next: AuditFilters | null) {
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

export const useAuditStore = () => useSyncExternalStore(auditStore.subscribe, () => target);
