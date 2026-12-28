import { Directory, File, Paths } from 'expo-file-system';
import { removeExports } from '../export/temp-file.ts';
import { isInside } from './inside.ts';

// Files the app leaves in the phone's cache folder for a moment (M23-37). Two kinds: an export on its way to the share
// sheet, and the copy the system file picker makes of a lead file or a chat attachment so the app can read it. Both are
// emptied together at the next start of the app and at sign-out, so a kill or a full phone in the middle of an upload
// leaves nothing behind for long. Nothing here logs a name, a path or a cell.

/** The folders the pickers copy into, in the cache, on Android and on iPhone (read from the pickers' own code): files from
 * the system file picker, and photos and videos from the library picker. */
export const PICKER_FOLDERS = ['DocumentPicker', 'ImagePicker'];

/** Removes every copy the file picker made. Never throws: a clean-up that fails must not break the screen. */
export function removePickerCopies(): void {
  try {
    for (const name of PICKER_FOLDERS) {
      const dir = new Directory(Paths.cache, name);
      if (dir.exists) dir.delete();
    }
  } catch {
    // Nothing more can be done here; the next start tries again.
  }
}

/**
 * Deletes one picked file once it has been sent or taken off (M23-14). Only a copy inside the app's own cache: a picker may
 * hand back the person's original, and that is never touched. Never throws.
 */
export function removePicked(uri: string): void {
  try {
    if (!isInside(Paths.cache.uri, uri)) return;
    const file = new File(uri);
    if (file.exists) file.delete();
  } catch {
    // The next start or sign-out empties the folder.
  }
}

/** Everything the app may have left in the cache: exports and the picker's copies. */
export function removeLeftovers(): void {
  removeExports();
  removePickerCopies();
}
