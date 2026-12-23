import { useSyncExternalStore } from 'react';
import { mediaCache } from './media-cache.ts';

// The unread-chat count behind the Inbox tab's badge, and a counter other screens bump when a chat was read, so the
// badge refreshes. In memory only; emptied with everything else at sign-out.
type Listener = () => void;
const listeners = new Set<Listener>();
let unread = 0;
let version = 0;
const emit = () => {
  for (const l of listeners) l();
};

export const inboxStore = {
  setUnread(n: number) {
    if (n !== unread) {
      unread = n;
      emit();
    }
  },
  /** A chat was opened or read: whoever shows the badge should ask again. */
  bump() {
    version += 1;
    emit();
  },
  clear() {
    mediaCache.clear();
    unread = 0;
    version += 1;
    emit();
  },
  subscribe(l: Listener) {
    listeners.add(l);
    return () => listeners.delete(l);
  },
};

export const useUnreadChats = () => useSyncExternalStore(inboxStore.subscribe, () => unread);
export const useInboxVersion = () => useSyncExternalStore(inboxStore.subscribe, () => version);
