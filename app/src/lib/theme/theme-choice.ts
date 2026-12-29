import { DEFAULT_THEME, type ThemeName } from '../../theme/theme.ts';
import type { TokenStore } from '../session/token-store.ts';

// The theme kept on this phone (M24 S1): `light` or `dark`, nothing else. It belongs to the phone, not to the person,
// so sign-out leaves it. Nothing kept, an unknown value or a keystore that fails all mean Light.
export async function readTheme(store: TokenStore): Promise<ThemeName> {
  const kept = await store.get().catch(() => null);
  return kept === 'dark' || kept === 'light' ? kept : DEFAULT_THEME;
}
