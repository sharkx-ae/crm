import { useSyncExternalStore } from 'react';

/** A counter shared by a sheet or form and the lists behind it: a write bumps it, a list that follows it asks again. */
export function createSignal() {
  const listeners = new Set<() => void>();
  let version = 0;
  const subscribe = (l: () => void) => {
    listeners.add(l);
    return () => listeners.delete(l);
  };
  return {
    bump() {
      version += 1;
      for (const l of listeners) l();
    },
    use: () => useSyncExternalStore(subscribe, () => version),
  };
}

/** A client project was created or edited (M19 S1). */
export const clientsChanged = createSignal();
