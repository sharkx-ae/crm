import { createContext, type ReactNode, useCallback, useContext, useMemo, useState } from 'react';
import { type Colors, DEFAULT_THEME, type ThemeName, themes } from './theme.ts';

// The theme of the app (M24 S1): Light or Dark, chosen by the person and kept on the phone. Every component takes its
// colours from here (`useTheme()`, or `themed()` for a style sheet), so a change shows at once on every open screen and
// nothing is mounted again: what was typed stays. scripts/check-theme.mjs refuses a fixed colour import.

export type Theme = {
  name: ThemeName;
  /** What the person chose. It differs from `name` only inside a <ThemeScope>. */
  chosen: ThemeName;
  colors: Colors;
  /** Settings changes the theme with this (M24 S4). */
  setTheme: (name: ThemeName) => void;
};

// Without a provider (a component drawn on its own) the app's first theme, Light.
const ThemeContext = createContext<Theme>({
  name: DEFAULT_THEME,
  chosen: DEFAULT_THEME,
  colors: themes[DEFAULT_THEME],
  setTheme: () => undefined,
});

export const useTheme = (): Theme => useContext(ThemeContext);

/** `initial` is read from the phone before the first screen shows; `save` keeps a new choice. */
export function ThemeProvider({
  initial,
  save,
  children,
}: {
  initial: ThemeName;
  save: (name: ThemeName) => void;
  children: ReactNode;
}) {
  const [name, setName] = useState(initial);
  const setTheme = useCallback(
    (next: ThemeName) => {
      setName(next);
      save(next);
    },
    [save],
  );
  const theme = useMemo(
    () => ({ name, chosen: name, colors: themes[name], setTheme }),
    [name, setTheme],
  );
  return <ThemeContext.Provider value={theme}>{children}</ThemeContext.Provider>;
}

/** A part that is always one theme, whatever the person chose: the opening animation and our own chat bubbles. */
export function ThemeScope({ name, children }: { name: ThemeName; children: ReactNode }) {
  const { chosen, setTheme } = useTheme();
  const theme = useMemo(
    () => ({ name, chosen, colors: themes[name], setTheme }),
    [name, chosen, setTheme],
  );
  return <ThemeContext.Provider value={theme}>{children}</ThemeContext.Provider>;
}

/**
 * A screen's styles in the current theme. `const useStyles = themed((colors) => StyleSheet.create({...}))`, then
 * `const styles = useStyles()` in the component. Each theme's sheet is made once.
 */
export function themed<T>(make: (colors: Colors) => T): () => T {
  const made = new Map<ThemeName, T>();
  // Every call of `themed` stands at the top of a module, so each hook is made once and never changes.
  // biome-ignore lint/correctness/noComponentHookFactories: see above
  return function useThemed() {
    const { name, colors } = useTheme();
    let sheet = made.get(name);
    if (sheet === undefined) {
      sheet = make(colors);
      made.set(name, sheet);
    }
    return sheet;
  };
}
