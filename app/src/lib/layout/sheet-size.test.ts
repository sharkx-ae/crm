import { describe, expect, it } from 'vitest';
import { sheetSize } from './sheet-size.ts';

// A phone of 360 x 800 with a 24 pt status bar and a 48 pt navigation bar (Android), or a 390 x 844 iPhone.
const android = { window: 800, top: 24, bottom: 48, ios: false, keyboard: 0, natural: 0 };
const iphone = { window: 844, top: 47, bottom: 34, ios: true, keyboard: 0, natural: 0 };

describe('sheetSize (M24 S5)', () => {
  it('leaves a sheet as tall as its content, at most 90 % of the window', () => {
    expect(sheetSize(android)).toEqual({ maxHeight: 720, height: undefined, paddingBottom: 0 });
  });

  it('on iOS leaves out the safe area the system adds below the content', () => {
    expect(sheetSize(iphone).maxHeight).toBe(Math.floor(844 * 0.9) - 34);
  });

  it('never reaches under the status bar', () => {
    expect(sheetSize({ ...android, window: 400, top: 60 }).maxHeight).toBe(340);
  });

  it('opens a long list at the maximum', () => {
    expect(sheetSize({ ...android, tall: true })).toMatchObject({ maxHeight: 720, height: 720 });
  });

  it('adds nothing when the whole sheet fits above the keyboard: the system moves it up', () => {
    // 300 high + 300 keyboard + 48 navigation bar is less than the 776 there is
    expect(sheetSize({ ...android, keyboard: 300, natural: 300 })).toEqual({
      maxHeight: 776 - 348,
      height: undefined,
      paddingBottom: 0,
    });
  });

  it('keeps the height of a tall sheet and pads only what the keyboard covers (Android)', () => {
    const open = sheetSize({ ...android, keyboard: 300, natural: 600 });
    // moved up as far as the top (776 - 600 = 176), so 348 - 176 = 172 are covered; 48 of them the footer already pads
    expect(open).toEqual({ maxHeight: 600, height: 600, paddingBottom: 172 - 48 });
  });

  it('the same on iOS, where the keyboard height already holds the safe area', () => {
    const open = sheetSize({ ...iphone, keyboard: 336, natural: 600 });
    expect(open).toEqual({ maxHeight: 600, height: 600, paddingBottom: 600 + 336 - 797 });
  });

  it('a long list keeps its height with the keyboard open, so it does not jump while searching', () => {
    expect(sheetSize({ ...android, keyboard: 300, tall: true })).toMatchObject({
      height: 720,
      paddingBottom: 720 + 348 - 776 - 48,
    });
  });

  it('keeps the button above the keyboard on the smallest phone', () => {
    const small = { window: 640, top: 24, bottom: 48, ios: false };
    for (const natural of [200, 350, 500, 576]) {
      const s = sheetSize({ ...small, keyboard: 280, natural });
      const shown = s.height ?? Math.min(natural, s.maxHeight);
      const lift = Math.min(640 - 24 - shown, 280 + 48);
      // What the keyboard still covers is no more than the padding and the footer's own safe area.
      expect(280 + 48 - lift).toBeLessThanOrEqual(s.paddingBottom + 48);
    }
  });

  it('works before the content was measured', () => {
    expect(sheetSize({ ...android, keyboard: 300 })).toMatchObject({
      maxHeight: 428,
      paddingBottom: 0,
    });
  });
});
