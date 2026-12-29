// M24 S5: how tall a bottom sheet may be. The sheet is as tall as its content (the screens library's `fitToContents`),
// so the only job here is the limit: at most 90 % of the window, then the content scrolls inside it. Pure, so it is
// unit tested. Wide windows use a dialog instead (dialog.ts).

const SHEET_MAX = 0.9;

export type SheetSize = {
  /** The tallest the sheet's content may be; past it the content scrolls, with title and buttons in place. */
  maxHeight: number;
  /** A fixed height: a long list that opens at the maximum, or a sheet held still above an open keyboard. */
  height?: number;
  /** Room at the bottom for the part of the sheet that the keyboard covers. */
  paddingBottom: number;
};

export function sheetSize({
  window,
  top,
  bottom,
  ios,
  keyboard,
  natural,
  tall = false,
}: {
  /** The window's height and its safe areas. */
  window: number;
  top: number;
  bottom: number;
  ios: boolean;
  /** As `useKeyboardHeight` reports it: 0 when hidden. */
  keyboard: number;
  /** The height the content took while the keyboard was closed; 0 when not measured yet. */
  natural: number;
  /** A long list: it opens at the maximum and stays there while the list is searched or loads. */
  tall?: boolean;
}): SheetSize {
  const room = Math.max(0, window - top);
  // iOS adds its own bottom safe area under a sheet sized to its content, so that part is not the content's.
  const added = ios ? bottom : 0;
  const max = Math.max(0, Math.floor(Math.min(window * SHEET_MAX, room)) - added);
  if (keyboard <= 0) return { maxHeight: max, height: tall ? max : undefined, paddingBottom: 0 };

  // Both platforms move a sheet up by the keyboard, but never past the top. Android's event gives the keyboard without
  // the navigation bar under it; the sheet is moved by both.
  const covered = ios ? keyboard : keyboard + bottom;
  const held = tall ? max : Math.min(natural, max);
  if (held > 0 && held + covered > room) {
    // It cannot move far enough. Its height stays (a change now would fight the system's move) and the content gives way
    // above the keyboard. On Android the footer already pads the navigation bar, which is part of what is covered.
    const hidden = held + covered - room;
    return {
      maxHeight: held,
      height: held,
      paddingBottom: Math.max(0, hidden - (ios ? 0 : bottom)),
    };
  }
  // It fits above the keyboard as it is: no padding, or it would be moved twice. It may grow up to the keyboard.
  const free = Math.max(0, Math.min(max, room - covered));
  return { maxHeight: free, height: tall ? free : undefined, paddingBottom: 0 };
}
