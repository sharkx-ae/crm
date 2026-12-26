import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { motion } from '../../theme/tokens.generated.ts';
import {
  canExit,
  entranceMs,
  exitMs,
  holdMs,
  SPLASH_LOGO_WIDTH,
  splashMotion,
  startValues,
  sweep,
} from './splash-plan.ts';

describe('splash plan (M12)', () => {
  it('keeps every step within the brand motion limit', () => {
    for (const ms of [
      splashMotion.riseMs,
      splashMotion.lineMs,
      splashMotion.exitMs,
      splashMotion.reducedExitMs,
    ]) {
      expect(ms).toBeLessThanOrEqual(motion.maxMs);
    }
    expect(splashMotion.lineDelayMs).toBeLessThan(splashMotion.riseMs); // the hairline starts while the lockup settles
  });

  it('has a 400 ms entrance and a 200 ms exit (150 ms fade with Reduce Motion)', () => {
    expect(entranceMs).toBe(400);
    expect(exitMs(false)).toBe(200);
    expect(exitMs(true)).toBe(150);
  });

  it('exits only when the app is ready and the entrance has finished', () => {
    expect(canExit({ ready: false, entranceDone: false, held: false })).toBe(false);
    expect(canExit({ ready: true, entranceDone: false, held: false })).toBe(false); // a fast start still waits for the animation
    expect(canExit({ ready: true, entranceDone: true, held: false })).toBe(false); // and for the hold
    expect(canExit({ ready: false, entranceDone: true, held: true })).toBe(false); // a slow start holds the last frame
    expect(canExit({ ready: true, entranceDone: true, held: true })).toBe(true);
    expect(holdMs).toBe(1800);
    expect(holdMs / sweep.ms).toBeGreaterThanOrEqual(2); // the moving line is seen at least twice
    expect(sweep.width).toBeLessThan(splashMotion.lineWidth);
  });

  it('Reduce Motion starts at rest: no rise, no scale, hairline already drawn', () => {
    expect(startValues(true)).toEqual({ rise: 1, line: 1 });
    expect(startValues(false)).toEqual({ rise: 0, line: 0 });
  });

  it('draws the lockup at the native splash width, which app.json also uses', () => {
    const app = JSON.parse(readFileSync(resolve('app.json'), 'utf8'));
    const plugin = app.expo.plugins.find(
      (p: unknown) => Array.isArray(p) && p[0] === 'expo-splash-screen',
    );
    expect(plugin[1].imageWidth).toBe(SPLASH_LOGO_WIDTH);
    expect(plugin[1].backgroundColor).toBe(app.expo.backgroundColor);
    expect(SPLASH_LOGO_WIDTH).toBeGreaterThanOrEqual(96); // the lockup minimum
  });

  it('keeps the hairline clear of the lockup by more than 2X of its width', () => {
    // Clear space is 2X, X being the monogram's stem height; at 220 wide that is well under 24 pt.
    expect(splashMotion.lineGap).toBeGreaterThanOrEqual(24);
  });
});
