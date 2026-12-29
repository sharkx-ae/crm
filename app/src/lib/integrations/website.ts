// The website form on the phone (M16 S4). Pure, so the tests run it without a screen.

/** The most site addresses the api takes (contracts/forms.ts). */
export const MAX_SITES = 20;

/**
 * The script a person pastes on the site: character for character the web's (web/src/components/integrations/wizard.tsx,
 * `SnippetStep`), with the web portal's address in front of /forms.js.
 */
export const formScript = (webUrl: string, key: string): string =>
  `<script src="${webUrl.replace(/\/+$/, '')}/forms.js" data-key="${key}" async></script>`;

// https://host[:port], with at most one closing slash: no path, no query, no fragment, no spaces.
const ORIGIN = /^https:\/\/[^\s/?#@]+\/?$/i;

export type SitesCheck =
  | { ok: true; origins: string[] }
  | { ok: false; reason: 'none' | 'https'; index: number };

/**
 * The addresses the person typed, ready to send: blanks dropped, a closing slash taken off, repeats once. The api has the
 * last word (it also checks the host); this stops the obvious mistakes before a request leaves the phone.
 */
export function checkSites(typed: readonly string[]): SitesCheck {
  const origins: string[] = [];
  for (const [index, raw] of typed.entries()) {
    const value = raw.trim();
    if (value === '') continue;
    if (!ORIGIN.test(value)) return { ok: false, reason: 'https', index };
    const clean = value.replace(/\/$/, '');
    if (!origins.includes(clean)) origins.push(clean);
  }
  return origins.length === 0 ? { ok: false, reason: 'none', index: 0 } : { ok: true, origins };
}

/** What the screen lists: the saved addresses, or one empty line when there are none yet. */
export const sitesToEdit = (saved: readonly string[]): string[] =>
  saved.length > 0 ? [...saved] : [''];

/**
 * Are the addresses on screen different from the saved ones? Blank rows and spaces around an address do not count, so an
 * added empty row alone does not ask "leave without saving?" (M23-25).
 */
export const sitesChanged = (typed: readonly string[], saved: readonly string[]): boolean => {
  const clean = (list: readonly string[]) => list.map((x) => x.trim()).filter((x) => x !== '');
  const a = clean(typed);
  const b = clean(saved);
  return a.length !== b.length || a.some((x, i) => x !== b[i]);
};

/** The page a person opens on a computer to scan the QR code of a WhatsApp number (M16 S5). It holds no sign-in. */
export const computerLink = (webUrl: string, projectId: string): string =>
  `${webUrl.replace(/\/+$/, '')}/p/${projectId}/integrations`;
