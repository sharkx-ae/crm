import type { ThemeName } from '../../theme/theme.ts';

/**
 * The colour of what the system draws in its bars (the status bar icons and, on Android, the navigation bar buttons):
 * light on Dark and on the opening animation, which is always dark; dark on Light (M24 S1).
 */
export const barStyle = (theme: ThemeName, splash: boolean): 'light' | 'dark' =>
  splash || theme === 'dark' ? 'light' : 'dark';
