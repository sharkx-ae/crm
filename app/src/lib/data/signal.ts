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

/** A client user or a manager was invited, disabled, enabled or removed (M17 S1, M19 S2). */
export const usersChanged = createSignal();
/** The client type, hours or website of the open client project was saved (M17 S4). */
export const projectSettingsChanged = createSignal();
/** A pipeline stage was added, renamed, moved or deleted (M17 S5). */
export const stagesChanged = createSignal();
