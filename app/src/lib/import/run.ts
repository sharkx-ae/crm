import type { CsvImportResponse, CsvMapping, CsvStageResponse } from '../../contracts/csv.ts';
import { ApiError, isStale } from '../api/error.ts';
import { FileTooLarge, FileUnreadable, MAX_FILE_BYTES, UploadTooSlow } from './problems.ts';

// The steps of an import (M18 S3), apart from the screen so they can be tested: send the file, start it once, read it
// until it is done. The import itself runs on the server, so leaving the screen does not stop it.

export type PickedFile = { uri: string; name: string; size: number | null };

/** True when the call never got an answer (offline, dropped, too slow): the server may or may not have done it. */
export const noAnswer = (e: unknown): boolean =>
  e instanceof ApiError && (e.kind === 'network' || e.kind === 'timeout');

/**
 * The api gives a request about 30 seconds (the phone allows 120). An upload that ran this long and then broke was cut
 * off for being slow, not for a lost connection: the person needs to hear that, since trying again cannot help (M22-15).
 */
export const SLOW_UPLOAD_MS = 25_000;

/** Did this failure come after the upload had been running long enough to be the api's time limit? */
export const cutOffForSlowness = (e: unknown, elapsedMs: number): boolean =>
  e instanceof ApiError && elapsedMs >= SLOW_UPLOAD_MS && (noAnswer(e) || e.status === 408);

/**
 * Sends the picked file for checking. The file's size is checked first (5 MB), and the phone's copy of the file is
 * removed afterwards, whatever happened. Nothing here adds a lead.
 */
export async function stageFile(
  file: PickedFile,
  deps: {
    read: (uri: string) => Promise<Blob>;
    send: (blob: Blob) => Promise<CsvStageResponse>;
    remove: (uri: string) => void;
    now?: () => number;
  },
): Promise<CsvStageResponse> {
  try {
    if (file.size !== null && file.size > MAX_FILE_BYTES) throw new FileTooLarge();
    let blob: Blob;
    try {
      blob = await deps.read(file.uri);
    } catch {
      throw new FileUnreadable();
    }
    if (blob.size > MAX_FILE_BYTES) throw new FileTooLarge();
    const now = deps.now ?? Date.now;
    const began = now();
    try {
      return await deps.send(blob);
    } catch (e) {
      if (cutOffForSlowness(e, now() - began)) throw new UploadTooSlow();
      throw e;
    }
  } finally {
    try {
      deps.remove(file.uri);
    } catch {
      // The picker's copy lives in the cache; the system clears it. Nothing else can be done here.
    }
  }
}

/**
 * Starts the import. When the answer is lost, the import's own state is read first: if it began, the screen goes on
 * from there; only if it is still waiting does the person get to tap Start again. The same upload is never started twice
 * by this app, and the server runs one file once even if it is asked twice.
 */
export async function startOnce(
  ids: { projectId: string; uploadId: string },
  mapping: CsvMapping,
  deps: {
    start: (projectId: string, uploadId: string, mapping: CsvMapping) => Promise<CsvImportResponse>;
    read: (projectId: string, uploadId: string) => Promise<CsvImportResponse>;
    onLostAnswer?: () => void;
  },
): Promise<CsvImportResponse | 'unknown'> {
  try {
    return await deps.start(ids.projectId, ids.uploadId, mapping);
  } catch (e) {
    // An answer that refused Start (not a rate limit, not a lost call) can still be an echo of a first Start that did
    // arrive: the import's own state decides, never the refusal's words (M23-41).
    if (!noAnswer(e)) {
      if (!(e instanceof ApiError) || e.kind !== 'api' || e.code === 'RATE_LIMITED') throw e;
      try {
        const state = await deps.read(ids.projectId, ids.uploadId);
        if (state.status !== 'staged') return state;
      } catch {
        // Cannot tell: the refusal is what the person reads.
      }
      throw e;
    }
    deps.onLostAnswer?.();
    let state: CsvImportResponse;
    try {
      state = await deps.read(ids.projectId, ids.uploadId);
    } catch (again) {
      // Offline, or any other answer: we do not know whether Start arrived, so never say it failed and never offer Start.
      if (isStale(again)) throw again;
      return 'unknown'; // the screen keeps asking, and offers Start only if the import is seen still waiting
    }
    if (state.status === 'staged') throw e; // it did not begin: the person may tap Start again
    return state;
  }
}

/** Has the server begun or ended the import? Until then the person must stay on the screen (M23-38). */
export const startConfirmed = (s: CsvImportResponse): boolean => s.status !== 'staged';

export const POLL_MS = 2000;

/**
 * Reads the import every 2 seconds until it is done or failed, while `stopped()` is false. A dropped connection is not
 * the end: it is reported and the reading goes on. Any other error ends it. `until` says which state ends the reading
 * (by default done or failed).
 */
export async function watchImport(
  read: () => Promise<CsvImportResponse>,
  o: {
    stopped: () => boolean;
    wait: (ms: number) => Promise<void>;
    onUpdate: (s: CsvImportResponse) => void;
    onWaiting: (waiting: boolean) => void;
    until?: (s: CsvImportResponse) => boolean;
  },
): Promise<CsvImportResponse | null> {
  while (!o.stopped()) {
    try {
      const state = await read();
      if (o.stopped()) return null;
      o.onWaiting(false);
      o.onUpdate(state);
      const ended = o.until ? o.until(state) : state.status === 'done' || state.status === 'failed';
      if (ended) return state;
    } catch (e) {
      if (!noAnswer(e)) throw e;
      if (o.stopped()) return null;
      o.onWaiting(true);
    }
    await o.wait(POLL_MS);
  }
  return null;
}
