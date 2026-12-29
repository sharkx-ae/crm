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

  // How far Android's sheet really rises (react-native-screens 4.31.0, SheetAnimationCoordinator
  // `calculateKeyboardShiftHidingBottomInset`): the free space above it, at most the keyboard with the navigation bar
  // under it, LESS that navigation bar.
  const androidLift = (room: number, shown: number, keyboard: number, bottom: number) =>
    Math.max(0, Math.min(Math.max(room - shown, 0), keyboard + bottom) - bottom);

  it('keeps the height of a tall sheet and pads only what the keyboard covers (Android)', () => {
    const open = sheetSize({ ...android, keyboard: 300, natural: 600 });
    // 776 - 600 = 176 are free, it rises 176 - 48 = 128, so 348 - 128 = 220 are covered; the footer pads 48 of them
    expect(androidLift(776, 600, 300, 48)).toBe(128);
    expect(open).toEqual({ maxHeight: 600, height: 600, paddingBottom: 220 - 48 });
  });

  it('pads the whole keyboard when the sheet cannot rise at all (Android)', () => {
    const open = sheetSize({ ...android, keyboard: 300, natural: 700 });
    expect(androidLift(776, 700, 300, 48)).toBe(28);
    expect(open.paddingBottom).toBe(300 - 28);
    // 20 free is less than the navigation bar: it stays where it is
    expect(androidLift(740, 720, 300, 48)).toBe(0);
    expect(sheetSize({ ...android, top: 60, keyboard: 300, natural: 720 }).paddingBottom).toBe(300);
  });

  it('the same on iOS, where the keyboard height already holds the safe area', () => {
    const open = sheetSize({ ...iphone, keyboard: 336, natural: 600 });
    expect(open).toEqual({ maxHeight: 600, height: 600, paddingBottom: 600 + 336 - 797 });
  });

  it('a long list keeps its height with the keyboard open, so it does not jump while searching', () => {
    // 720 high in 776: 56 are free and it rises 56 - 48 = 8
    expect(sheetSize({ ...android, keyboard: 300, tall: true })).toMatchObject({
      height: 720,
      paddingBottom: 300 - 8,
    });
  });

  it.each([48, 24, 16, 0])(
    'keeps the button above the keyboard on the smallest phone, navigation bar %i',
    (bottom) => {
      const small = { window: 640, top: 24, bottom, ios: false };
      for (const natural of [200, 260, 300, 350, 400, 500, 576]) {
        const s = sheetSize({ ...small, keyboard: 260, natural });
        const shown = s.height ?? Math.min(natural, s.maxHeight);
        const lift = androidLift(640 - 24, shown, 260, bottom);
        // What the keyboard still covers is no more than the padding and the footer's own safe area, and no padding is
        // there for nothing.
        const covered = 260 + bottom - lift;
        expect(covered).toBeLessThanOrEqual(s.paddingBottom + bottom);
        if (s.paddingBottom > 0) expect(covered).toBe(s.paddingBottom + bottom);
      }
    },
  );

  it('works before the content was measured', () => {
    expect(sheetSize({ ...android, keyboard: 300 })).toMatchObject({
      maxHeight: 428,
      paddingBottom: 0,
    });
  });
});
