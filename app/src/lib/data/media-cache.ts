// The pictures of the open chat, in memory only (M0 decision 5): a few recent ones so that scrolling back does not
// download the same photo again. Emptied at sign-out with everything else. Never written to disk.
const MAX = 12;
const cache = new Map<string, string>();

export const mediaCache = {
  get(key: string): string | undefined {
    const hit = cache.get(key);
    if (hit !== undefined) {
      cache.delete(key);
      cache.set(key, hit); // most recently used last
    }
    return hit;
  },
  set(key: string, uri: string) {
    cache.delete(key);
    cache.set(key, uri);
    while (cache.size > MAX) {
      const oldest = cache.keys().next().value;
      if (oldest === undefined) break;
      cache.delete(oldest);
    }
  },
  clear() {
    cache.clear();
  },
  size: () => cache.size,
};
