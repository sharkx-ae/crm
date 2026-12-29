import { t } from '../i18n/index.ts';
import { ApiError, isStale } from './error.ts';

/** Why a call failed, when that is known: no connection, no answer in time, no permission, gone, or too many attempts. */
export function knownReason(error: unknown): string | null {
  if (!(error instanceof ApiError)) return null;
  if (error.kind === 'network') return t('states.error.network');
  if (error.kind === 'timeout') return t('states.error.timeout');
  if (error.kind !== 'api') return null;
  switch (error.code) {
    case 'FORBIDDEN':
      return t('states.error.forbidden');
    case 'NOT_FOUND':
      return t('states.error.notFound');
    case 'RATE_LIMITED':
      return error.retryAfterSec
        ? t('states.error.rateLimited', { seconds: error.retryAfterSec })
        : null;
    default:
      return null;
  }
}

/**
 * What the person reads for something that could not be LOADED: what happened and what to do. Never the raw code, never a
 * body. Empty for an answer of a session that is gone: nothing to tell (M23-01).
 */
export const errorMessage = (error: unknown): string =>
  isStale(error) ? '' : (knownReason(error) ?? t('states.error.generic'));

/** The same for a change that could not be SAVED: without a known reason the caller says what did not work (M23-06). */
export const saveErrorMessage = (error: unknown, failed: string): string =>
  isStale(error) ? '' : (knownReason(error) ?? failed);
