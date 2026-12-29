import { ApiError } from '../api/error.ts';

// What a screen does when a call fails (M23-21). The first load, or a load for another key, that fails shows the error
// page. A REFRESH that fails (a pull to refresh, or the quiet refresh after a save) must not throw away what is already
// on screen: the content stays and the person is told it could not be refreshed. Unless the api says that it is not there any
// more, or not for this person: a deleted contact must not stay on screen as if only the connection were bad.
export type LoadStatus = 'loading' | 'ready' | 'error';

/** Deleted, or not for this person any more: what is on screen must go. */
export const isTakenAway = (error: unknown): boolean =>
  error instanceof ApiError &&
  error.kind === 'api' &&
  (error.status === 403 || error.status === 404);

export const onLoadFailure = (
  current: LoadStatus,
  refreshing: boolean,
  error?: unknown,
): 'keep' | 'show' => (refreshing && current === 'ready' && !isTakenAway(error) ? 'keep' : 'show');
