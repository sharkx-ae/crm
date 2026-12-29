import { ApiError, isSessionOver } from '../api/error.ts';
import { saveErrorMessage } from '../api/error-message.ts';

/**
 * The end of a sheet or form that saves, and then goes back (M23-07). A sheet that was swiped or closed while it saved
 * must not go back again: that would close the screen under it. And a failure that comes after it was closed is still told
 * (`gone`), not lost. What must happen whether or not the sheet is still there (stores, the confirmation) belongs in
 * `save`; only leaving and the message in the sheet depend on it being open.
 */
export async function saveThen<T>(o: {
  save: () => Promise<T>;
  stillOpen: () => boolean;
  /** Goes back. Only called when the sheet is still open after a save. */
  leave: () => void;
  /** What did not work, for an error without a known reason (a server error). */
  failed: string;
  /** Shows the message inside the open sheet (the text typed stays). */
  inSheet: (message: string) => void;
  /** Tells the message when the sheet was closed before the answer came. */
  gone: (message: string) => void;
  /** What it was about is not there any more (404): tells it where it outlives the sheet, which then closes (M13 S2). */
  missing?: (message: string) => void;
  /** Takes the busy state off. Only called while the sheet is open. */
  end: () => void;
}): Promise<void> {
  try {
    await o.save();
    if (o.stillOpen()) o.leave();
  } catch (e) {
    if (isSessionOver(e)) return; // the session changed meanwhile: nothing to tell
    const message = saveErrorMessage(e, o.failed);
    if (o.missing && e instanceof ApiError && e.code === 'NOT_FOUND') {
      o.missing(message);
      if (o.stillOpen()) o.leave();
    } else if (o.stillOpen()) o.inSheet(message);
    else o.gone(message);
  } finally {
    if (o.stillOpen()) o.end();
  }
}
