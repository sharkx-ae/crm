import { motion } from '../../theme/tokens.generated.ts';

// The numbers and rules of the animated splash (M12), kept apart from the component so they can be tested.

/** The lockup's width on the native splash (`app.json` imageWidth) and on the animated one: one number, two layers. */
export const SPLASH_LOGO_WIDTH = 220;

/** Every step is at most `motion.maxMs` (brand: 250 ms). */
export const splashMotion = {
  riseMs: 250,
  riseFromY: 8,
  riseFromScale: 0.97,
  lineDelayMs: 150,
  lineMs: 250,
  /** The Spectrum hairline: 140 wide, 3 high, 24 under the lockup. */
  lineWidth: 140,
  lineHeight: 3,
  lineGap: 24,
  exitMs: 200,
  /** Reduce Motion: nothing moves, the exit is a plain fade. */
  reducedExitMs: 150,
} as const;

/** The whole entrance: the rise and the hairline run together and the later one ends it (400 ms). */
export const entranceMs = Math.max(
  splashMotion.riseMs,
  splashMotion.lineDelayMs + splashMotion.lineMs,
);

/** How long the finished lockup stays on screen before the splash may leave (the steps themselves stay within the brand
 * motion limit; the pause is what makes the splash last). Total on a fast start: entrance 400 + hold 1800 + exit 200. */
export const holdMs = 1800;

/** After the hairline has drawn in, a bright stretch of it keeps sweeping start to end until the splash leaves, so the
 * movement can be seen. It is an ambient loop, not a transition: it is not held to the 250 ms step limit. Two sweeps
 * fit in the hold. */
export const sweep = { ms: 900, width: 40 } as const;

export const exitMs = (reduceMotion: boolean) =>
  reduceMotion ? splashMotion.reducedExitMs : splashMotion.exitMs;

/** Where the lockup and the hairline start. With Reduce Motion they are simply there. */
export function startValues(reduceMotion: boolean) {
  return reduceMotion ? { rise: 1, line: 1 } : { rise: 0, line: 0 }; // 0 = offset 8 pt and scale 0.97, hairline not drawn; 1 = at rest
}

/** The splash leaves only when the app is ready AND the entrance and the hold have finished: never a cut-off animation, never a wait
 * longer than the animation itself on a fast start. */
export function canExit(state: { ready: boolean; entranceDone: boolean; held: boolean }): boolean {
  return state.ready && state.entranceDone && state.held;
}

export const withinBrandMotion = (ms: number) => ms <= motion.maxMs;
