/** What to pad at the bottom: the keyboard, minus the part the safe area already covers. Pure, so it is tested. */
export const keyboardPadding = (keyboard: number, bottomInset: number): number =>
  keyboard > 0 ? Math.max(0, keyboard - bottomInset) : 0;
