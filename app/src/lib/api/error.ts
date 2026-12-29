import type { ErrorCode } from '../../contracts/common.ts';

// `api` = the api answered with a CONTRACTS §7 error body. The rest never reached a valid answer.
// `stale` = an answer came back for a session that is no longer the one in use (sign-out, or another sign-in, while the
// request was open). It is dropped, success or error, and no screen says anything for it (M23-01, M23-16, M23-17).
export type ApiErrorKind = 'api' | 'network' | 'timeout' | 'contract' | 'stale';

export class ApiError extends Error {
  code: ErrorCode;
  status: number;
  kind: ApiErrorKind;
  details?: Record<string, unknown>;
  retryAfterSec?: number;

  constructor(
    code: ErrorCode,
    status: number,
    opts: {
      kind?: ApiErrorKind;
      details?: Record<string, unknown>;
      retryAfterSec?: number;
    } = {},
  ) {
    super(code);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
    this.kind = opts.kind ?? 'api';
    this.details = opts.details;
    this.retryAfterSec = opts.retryAfterSec;
  }
}

/** True for an answer that was dropped because the session changed while it was on its way. */
export const isStale = (e: unknown): boolean => e instanceof ApiError && e.kind === 'stale';

/**
 * True when the session the call was made in is no longer there: its answer was dropped, or the answer itself ended it (a
 * 401). The sign-in page is on screen then, so a save says nothing: no alert may show a name over it (M23-50).
 */
export const isSessionOver = (e: unknown): boolean =>
  isStale(e) || (e instanceof ApiError && e.kind === 'api' && e.status === 401);
