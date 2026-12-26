// A screen's filters, tab, sort and page live in its address (?tab=mql&q=...). Leaving through the sidebar used to drop
// them. This remembers the last address of each screen for the rest of the browser session, so the sidebar link opens
// the screen as it was left, until the person changes or clears the filter. Per tab, never sent to the server, and
// gone when the session ends (a signed-out person leaves nothing behind).

/**
 * Parameters that are not a filter: an open drawer or chat, and the one-time answer of a platform sign-in (`connected`,
 * `error`). They are never remembered, or the sidebar link would reopen the screen with the old error and show it again.
 */
const TRANSIENT = ['lead', 'contact', 'ticket', 'in', 'c', 'd', 'connected', 'error'];
const PREFIX = 'sx.view:';

function store(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

/** The part of `search` worth remembering ("?tab=mql", or "" for none). */
export function filterSearch(search: string): string {
  const params = new URLSearchParams(search);
  for (const key of TRANSIENT) params.delete(key);
  const out = params.toString();
  return out ? `?${out}` : '';
}

export function saveView(path: string, search: string): void {
  const s = store();
  if (!s) return;
  const value = filterSearch(search);
  if (value) s.setItem(PREFIX + path, value);
  else s.removeItem(PREFIX + path);
}

export function savedView(path: string): string {
  // Cleaned on the way out too: an address saved before these parameters were excluded must not bring them back.
  return filterSearch(store()?.getItem(PREFIX + path) ?? '');
}

/** Forget every remembered screen (sign out). */
export function clearSavedViews(): void {
  const s = store();
  if (!s) return;
  for (const key of Object.keys(s)) if (key.startsWith(PREFIX)) s.removeItem(key);
}
