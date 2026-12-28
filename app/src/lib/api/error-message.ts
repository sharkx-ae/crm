import { t } from '../i18n/index.ts';
import { ApiError } from './error.ts';

/** What the person reads for a failed call: what happened and what to do. Never the raw code, never a body. */
export function errorMessage(error: unknown): string {
  if (!(error instanceof ApiError)) return t('states.error.generic');
  if (error.kind === 'stale') return ''; // an answer of a session that is gone: nothing to tell (M23-01)
  if (error.kind === 'network') return t('states.error.network');
  if (error.kind === 'timeout') return t('states.error.timeout');
  if (error.kind === 'contract') return t('states.error.generic');
  switch (error.code) {
    case 'FORBIDDEN':
      return t('states.error.forbidden');
    case 'NOT_FOUND':
      return t('states.error.notFound');
    case 'RATE_LIMITED':
      return error.retryAfterSec
        ? t('states.error.rateLimited', { seconds: error.retryAfterSec })
        : t('states.error.generic');
    default:
      return t('states.error.generic');
  }
}
