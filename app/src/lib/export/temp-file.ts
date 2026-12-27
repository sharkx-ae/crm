import { Directory, File, Paths } from 'expo-file-system';

// The one exception to "nothing on the phone" (M0 decision 5, M18 S2): an export is written to the app's temporary cache
// only to hand it to the share sheet. It lives in one folder, so one call removes every trace. It is removed when the share
// sheet closes, when the export is cancelled or fails, at the next start of the app and at sign-out. It is never saved to
// Files or Photos by the app. Nothing here logs a name, a path or a row.
const FOLDER = 'yan-crm-export';

const folder = () => new Directory(Paths.cache, FOLDER);

/** Removes every export file. Never throws: a clean-up that fails must not break the screen that called it. */
export function removeExports(): void {
  try {
    const dir = folder();
    if (dir.exists) dir.delete();
  } catch {
    // Nothing more can be done here; the next start tries again.
  }
}

export type ExportFile = {
  /** The file:// address the share sheet takes. */
  uri: string;
  append: (text: string) => void;
  /** Removes this file (and the folder, which holds nothing else). */
  remove: () => void;
};

/** A new, empty file with this name (it replaces an earlier one of the same name). */
export function createExportFile(name: string): ExportFile {
  const dir = folder();
  dir.create({ intermediates: true, idempotent: true });
  const file = new File(dir, name);
  file.create({ overwrite: true });
  return {
    uri: file.uri,
    append: (text) => file.write(text, { append: true }),
    remove: removeExports,
  };
}
