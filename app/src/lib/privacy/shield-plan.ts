export type ShieldPlan = 'ios-blur' | 'android-secure' | 'off';

/**
 * How the app hides its content in the system's app switcher (M0d: "the app hides its content in the app switcher
 * snapshot"). iOS blurs the snapshot. Android's only way to blank the recents thumbnail is the secure-window flag,
 * which also blocks screenshots: that is the price of the protection, so it is applied to release builds only and a
 * developer can still take screenshots of a development build. The web preview has no app switcher.
 */
export function shieldPlan(platform: string, dev: boolean): ShieldPlan {
  if (dev) return 'off';
  if (platform === 'ios') return 'ios-blur';
  if (platform === 'android') return 'android-secure';
  return 'off';
}
