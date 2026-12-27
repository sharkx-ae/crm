import * as Sharing from 'expo-sharing';
import { AppState, Platform } from 'react-native';
import { t } from '../i18n/index.ts';

/** Opens the system share sheet for a file. The person chooses where it goes: the app never saves it to Files or Photos. */
export async function shareFile(uri: string): Promise<void> {
  if (!(await Sharing.isAvailableAsync())) throw new SharingUnavailable();
  await Sharing.shareAsync(uri, {
    mimeType: 'text/csv',
    UTI: 'public.comma-separated-values-text',
    dialogTitle: t('reports.export.shareTitle'),
  });
}

export class SharingUnavailable extends Error {
  constructor() {
    super('sharing unavailable');
    this.name = 'SharingUnavailable';
  }
}

/** If the app never comes back to the front after a share, the file is removed after this long anyway. */
const SAFETY_MS = 5 * 60_000;

/**
 * Removes the file when the share sheet has closed. On iOS the promise of `shareAsync` settles when the sheet closes, so
 * the file goes at once. On Android it can settle while the sheet opens and the chosen app may still be reading the file,
 * so it goes when the app is in front again, and in any case after five minutes.
 */
export function removeWhenSheetClosed(remove: () => void): void {
  if (Platform.OS !== 'android') {
    remove();
    return;
  }
  let left = AppState.currentState !== 'active';
  const done = () => {
    sub.remove();
    clearTimeout(timer);
    remove();
  };
  const sub = AppState.addEventListener('change', (state) => {
    if (state !== 'active') left = true;
    else if (left) done();
  });
  const timer = setTimeout(done, SAFETY_MS);
}
