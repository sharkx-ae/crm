import type { CsvImportResponse, CsvMapping, CsvStageResponse } from '../../contracts/csv.ts';
import { ApiError } from '../api/error.ts';
import { FileTooLarge, FileUnreadable, MAX_FILE_BYTES } from './problems.ts';

// The steps of an import (M18 S3), apart from the screen so they can be tested: send the file, start it once, read it
// until it is done. The import itself runs on the server, so leaving the screen does not stop it.

export type PickedFile = { uri: string; name: string; size: number | null };

/** True when the call never got an answer (offline, dropped, too slow): the server may or may not have done it. */
export const noAnswer = (e: unknown): boolean =>
  e instanceof ApiError && (e.kind === 'network' || e.kind === 'timeout');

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
    return await deps.send(blob);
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
    if (!noAnswer(e)) throw e;
    deps.onLostAnswer?.();
    let state: CsvImportResponse;
    try {
      state = await deps.read(ids.projectId, ids.uploadId);
    } catch (again) {
      if (noAnswer(again)) return 'unknown'; // still offline: the screen keeps asking and never offers Start meanwhile
      throw again;
    }
    if (state.status === 'staged') throw e; // it did not begin: the person may tap Start again
    return state;
  }
}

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
