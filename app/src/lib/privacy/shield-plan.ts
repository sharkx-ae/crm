export type ShieldPlan = 'ios-blur' | 'off';

/**
 * How the app hides its content in the system's app switcher. iOS blurs the snapshot, which leaves screenshots alone.
 * Android's only way to blank the recents thumbnail is the secure-window flag, which also blocks screenshots; people
 * need screenshots (Vansh, 2026-12-30), so Android is not shielded. Off in development and in the web preview.
 */
export function shieldPlan(platform: string, dev: boolean): ShieldPlan {
  if (dev) return 'off';
  return platform === 'ios' ? 'ios-blur' : 'off';
}
