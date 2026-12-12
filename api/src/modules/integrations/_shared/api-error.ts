import type { HttpFailure } from './http.ts';

// F9b: the error every polled platform's client throws (LinkedIn, Snapchat; F9c-style platforms reuse it). It carries a kind
// and the HTTP status, never a URL, header, token or body, so it is safe to log and to turn into a reason.

/**
 * `unavailable`: timeout, network, 5xx, a body we cannot read (retry). `rate_limit`: the platform is throttling us (retry
 * later, never a lost lead). `auth`: the token is refused (expired or revoked: Reconnect). `permission`: signed in, but a
 * role or product is missing. `rejected`: any other refusal.
 */
export type LeadApiErrorKind = 'unavailable' | 'rate_limit' | 'auth' | 'permission' | 'rejected';

export class LeadApiError extends Error {
  readonly kind: LeadApiErrorKind;
  readonly status: number | null;
  readonly retryAfterSec: number | null;
  constructor(
    kind: LeadApiErrorKind,
    status: number | null = null,
    retryAfterSec: number | null = null,
  ) {
    super(`platform request failed (${kind})`);
    this.name = 'LeadApiError';
    this.kind = kind;
    this.status = status;
    this.retryAfterSec = retryAfterSec;
  }
}

/** Transient trouble: the queue should retry rather than lose the work. */
export const isTransient = (err: unknown): boolean =>
  err instanceof LeadApiError && (err.kind === 'unavailable' || err.kind === 'rate_limit');

/** An HTTP-level failure → its kind. 401 and 403 and 429 mean what they say. */
export function fromHttp(f: HttpFailure): LeadApiError {
  const retryAfterSec = f.retryAfterSec ?? null;
  if (f.kind === 'unavailable') return new LeadApiError('unavailable', f.status, retryAfterSec);
  if (f.status === 401) return new LeadApiError('auth', f.status, retryAfterSec);
  if (f.status === 403) return new LeadApiError('permission', f.status, retryAfterSec);
  if (f.status === 429) return new LeadApiError('rate_limit', f.status, retryAfterSec);
  return new LeadApiError('rejected', f.status, retryAfterSec);
}
