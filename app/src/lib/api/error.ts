import type { ErrorCode } from '../../contracts/common.ts';

// `api` = the api answered with a CONTRACTS §7 error body. The rest never reached a valid answer.
export type ApiErrorKind = 'api' | 'network' | 'timeout' | 'contract';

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
