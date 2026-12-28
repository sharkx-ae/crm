import { Directory, Paths } from 'expo-file-system';
import { removeExports } from '../export/temp-file.ts';

// Files the app leaves in the phone's cache folder for a moment (M23-37). Two kinds: an export on its way to the share
// sheet, and the copy the system file picker makes of a lead file or a chat attachment so the app can read it. Both are
// emptied together at the next start of the app and at sign-out, so a kill or a full phone in the middle of an upload
// leaves nothing behind for long. Nothing here logs a name, a path or a cell.

/** The folder the picker copies into, in the cache, on Android and on iPhone (both read from the picker's own code). */
export const PICKER_FOLDER = 'DocumentPicker';

/** Removes every copy the file picker made. Never throws: a clean-up that fails must not break the screen. */
export function removePickerCopies(): void {
  try {
    const dir = new Directory(Paths.cache, PICKER_FOLDER);
    if (dir.exists) dir.delete();
  } catch {
    // Nothing more can be done here; the next start tries again.
  }
}

/** Everything the app may have left in the cache: exports and the picker's copies. */
export function removeLeftovers(): void {
  removeExports();
  removePickerCopies();
}
