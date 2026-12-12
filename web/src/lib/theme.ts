// The portal's two themes (R3 D2: dark is the default; the light roles live in yan-theme.css and tokens.json).
// The choice is a plain preference cookie, not tenant data, so the server can render the right theme on the first byte.
export const THEMES = ['dark', 'light'] as const;
export type Theme = (typeof THEMES)[number];
export const DEFAULT_THEME: Theme = 'dark';
export const THEME_COOKIE = 'yan_theme';
/** One year, in seconds. */
export const THEME_MAX_AGE = 60 * 60 * 24 * 365;

/** Anything that is not exactly a known theme is the default, so a hand-edited cookie never breaks the page. */
export function parseTheme(value: string | null | undefined): Theme {
  return THEMES.find((t) => t === value) ?? DEFAULT_THEME;
}

/** The value of `data-theme` on <html> (the selectors in yan-theme.css). */
export const themeAttr = (theme: Theme): string => `yan-${theme}`;

export const otherTheme = (theme: Theme): Theme => (theme === 'dark' ? 'light' : 'dark');
