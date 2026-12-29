import { DEFAULT_THEME, type ThemeName } from '../../theme/theme.ts';
import type { TokenStore } from '../session/token-store.ts';

// The theme kept on this phone (M24 S1): `light` or `dark`, nothing else. It belongs to the phone, not to the person,
// so sign-out leaves it. Nothing kept, an unknown value or a keystore that fails all mean Light; so does one that does
// not answer in time, because the first screen waits for this read.
export const THEME_READ_LIMIT_MS = 1000;

export async function readTheme(store: TokenStore): Promise<ThemeName> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), THEME_READ_LIMIT_MS);
  });
  const kept = await Promise.race([store.get().catch(() => null), late]);
  clearTimeout(timer);
  return kept === 'dark' || kept === 'light' ? kept : DEFAULT_THEME;
}
