// M9: the tallest a centred dialog may be. Never more than 90% of the window, and never more than what is left once the
// scrim's own padding (status bar, keyboard, home indicator) is taken off. Without the second limit a dialog taller than
// the free space is centred and spills out of both ends: the title under the notch, the button under the keyboard.
// Pure, so it is unit tested.
export function dialogMaxHeight(windowHeight: number, padTop: number, padBottom: number): number {
  const free = Math.max(0, windowHeight - padTop - padBottom);
  return Math.min(windowHeight * 0.9, free);
}

/** The row of a card grid that holds `anchorId`, so a list that changes its column count can scroll back to it. */
export function anchorRow(
  ids: readonly string[],
  anchorId: string | null,
  columns: number,
): number | null {
  if (anchorId === null) return null;
  const at = ids.indexOf(anchorId);
  if (at < 0) return null;
  const n = Number.isFinite(columns) && columns >= 1 ? Math.floor(columns) : 1;
  return Math.floor(at / n);
}
