'use client';

import { createContext, type ReactNode, useCallback, useContext, useMemo, useState } from 'react';
import { THEME_COOKIE, THEME_MAX_AGE, type Theme, themeAttr } from '../../lib/theme.ts';

type ThemeState = { theme: Theme; setTheme: (theme: Theme) => void };

const ThemeContext = createContext<ThemeState>({ theme: 'dark', setTheme: () => {} });

/**
 * The current theme and a way to change it. The server renders <html data-theme> from the cookie; changing it here
 * flips the attribute at once (no reload, no flash) and saves the choice for the next page.
 */
export function ThemeProvider({ initial, children }: { initial: Theme; children: ReactNode }) {
  const [theme, set] = useState<Theme>(initial);
  const setTheme = useCallback((next: Theme) => {
    set(next);
    document.documentElement.dataset.theme = themeAttr(next);
    const secure = window.location.protocol === 'https:' ? '; secure' : '';
    // A preference cookie the server also reads; it holds no personal data, so the browser may write it.
    // biome-ignore lint/suspicious/noDocumentCookie: no cookie store API in every supported browser, and this is not a secret
    document.cookie = `${THEME_COOKIE}=${next}; path=/; max-age=${THEME_MAX_AGE}; samesite=lax${secure}`;
  }, []);
  const value = useMemo(() => ({ theme, setTheme }), [theme, setTheme]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export const useTheme = (): ThemeState => useContext(ThemeContext);
