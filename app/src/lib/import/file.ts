import { File } from 'expo-file-system';
import { removeSystemCopies } from '../files/leftovers.ts';
import type { PickedFile } from './run.ts';

// The phone side of the import: the system file picker (CSV and Excel), reading the picked file as bytes, and removing
// the picker's copy afterwards. Nothing here logs a name, a path or a cell.
const TYPES = [
  'text/csv',
  'text/comma-separated-values',
  'text/plain',
  'application/csv',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.oasis.opendocument.spreadsheet', // .ods, which the web takes too
];

/** One file from the phone's files, copied to the app's cache so it can be read. Null when the person cancels. */
export async function pickLeadFile(): Promise<PickedFile | null> {
  const Picker = await import('expo-document-picker');
  const res = await Picker.getDocumentAsync({
    type: TYPES,
    copyToCacheDirectory: true,
    multiple: false,
  });
  removeSystemCopies(); // the app reads the picker's copy (M23-37)
  const a = res.canceled ? null : res.assets[0];
  if (!a) return null;
  return { uri: a.uri, name: a.name, size: a.size ?? null };
}

/** The bytes of the picked file, read only when it is sent. */
export async function readFile(uri: string): Promise<Blob> {
  const res = await fetch(uri);
  return res.blob();
}

/** Removes the picker's copy. Never throws a thing the caller needs to know about. */
export function removeFile(uri: string): void {
  const file = new File(uri);
  if (file.exists) file.delete();
}
