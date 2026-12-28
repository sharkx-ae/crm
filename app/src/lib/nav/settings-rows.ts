import type { IconName } from '../../components/ui/icon.tsx';

/**
 * The rows of Settings (M17), in the web's order of tabs. ADD A ROW ONLY WHEN ITS SCREEN IS BUILT. `path` is also its rule in
 * GUARDED (menu.ts), so the list and the screen always agree.
 */
export type SettingsRow = { key: SettingsKey; icon: IconName; path: string };
export type SettingsKey =
  | 'clientUsers'
  | 'qualification'
  | 'conversion'
  | 'clientType'
  | 'hours'
  | 'stages';

export const SETTINGS: readonly SettingsRow[] = [
  { key: 'conversion', icon: 'zap', path: '/settings/conversion' },
];
