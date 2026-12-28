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

/** Deletes a folder if it is there. Never throws: one that cannot be deleted must not keep the next one from going. */
function removeFolder(dir: Directory): void {
  try {
    if (dir.exists) dir.delete();
  } catch {
    // Nothing more can be done here; the next start tries again.
  }
}

const IPHONE_CACHE = /\/Library\/Caches\/?$/;

/**
 * iPhone only: before the file picker makes its copy, the system makes one of its own in `tmp/<app id>-Inbox/`, beside the
 * cache folder and not in it. It is not needed once the picker has answered. Never throws.
 */
export function removeSystemCopies(): void {
  try {
    const cache = Paths.cache.uri;
    if (!IPHONE_CACHE.test(cache)) return;
    const tmp = new Directory(cache.replace(IPHONE_CACHE, '/tmp/'));
    if (!tmp.exists) return;
    for (const item of tmp.list()) {
      if (item instanceof Directory && item.name.endsWith('-Inbox')) removeFolder(item);
    }
  } catch {
    // As above.
  }
}

/** Removes every copy the pickers made. Never throws: a clean-up that fails must not break the screen. */
export function removePickerCopies(): void {
  for (const name of PICKER_FOLDERS) removeFolder(new Directory(Paths.cache, name));
  removeSystemCopies();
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
