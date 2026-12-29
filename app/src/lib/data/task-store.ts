import { useSyncExternalStore } from 'react';
import type { Task } from '../../contracts/tasks.ts';

// The tasks the list just loaded, so the task detail (a separate route) can show one without asking again.
type Listener = () => void;
const listeners = new Set<Listener>();
const tasks = new Map<string, Task>();
const NO_ZONE = 'UTC';
let timezone = NO_ZONE;
let version = 0;
// `changed` = a change the list should hear about (a task was finished). Loading a list is not one: if it were, the
// list would reload itself every time it loaded.
const emit = (changed: boolean) => {
  if (changed) version += 1;
  for (const l of listeners) l();
};

export const taskStore = {
  load(list: Task[], zone: string) {
    for (const t of list) tasks.set(t.id, t);
    timezone = zone;
    emit(false);
  },
  get: (id: string) => tasks.get(id),
  zone: () => timezone,
  /** Replace one task (after it was completed). */
  put(t: Task) {
    tasks.set(t.id, t);
    emit(true);
  },
  /** A lead was edited (M24 S8): its tasks carry its name as it is now, and the list asks again. */
  leadEdited(leadId: string, leadName: string | null) {
    for (const t of tasks.values()) {
      if (t.leadId === leadId) tasks.set(t.id, { ...t, leadName });
    }
    emit(true);
  },
  /** A task may have changed elsewhere: the list asks again. */
  touch() {
    emit(true);
  },
  clear() {
    tasks.clear();
    timezone = NO_ZONE; // the next client project's own zone arrives with its list (M23-12)
    emit(true);
  },
  subscribe(l: Listener) {
    listeners.add(l);
    return () => listeners.delete(l);
  },
  version: () => version,
};

export const useStoredTask = (id: string) =>
  useSyncExternalStore(taskStore.subscribe, () => tasks.get(id));
export const useTaskVersion = () => useSyncExternalStore(taskStore.subscribe, taskStore.version);
