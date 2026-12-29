import { useSyncExternalStore } from 'react';

// When this phone last got the numbers of Overview or Reports, for each client project (Settings, M24 S4). A time and a
// client project id, nothing else, in memory only: emptied at sign-out.
const times = new Map<string, string>();
// Moves on at sign-out: an answer asked for before it is not written down for the next person.
let generation = 0;
const listeners = new Set<() => void>();
const changed = () => {
  for (const l of listeners) l();
};

export const updatedStore = {
  /** Taken when the numbers are asked for, and given back to `learn`. */
  generation: () => generation,
  /** The numbers of this client project have arrived. */
  learn(projectId: string, asked: number, at: string = new Date().toISOString()) {
    if (asked !== generation) return;
    times.set(projectId, at);
    changed();
  },
  get: (projectId: string): string | null => times.get(projectId) ?? null,
  clear() {
    generation += 1;
    times.clear();
    changed();
  },
  subscribe(l: () => void) {
    listeners.add(l);
    return () => listeners.delete(l);
  },
};

export const useUpdatedAt = (projectId: string | null): string | null =>
  useSyncExternalStore(updatedStore.subscribe, () =>
    projectId ? updatedStore.get(projectId) : null,
  );
