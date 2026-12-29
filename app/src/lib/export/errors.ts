import { ApiError } from '../api/error.ts';
import { t } from '../i18n/index.ts';

/** What the person reads when an export fails: too many leads, too many exports, or the plain "did not work". */
export function exportErrorText(error: unknown): string {
  if (error instanceof ApiError && error.kind === 'api') {
    if (error.code === 'VALIDATION' && error.details?.reason === 'too_many') {
      return t('reports.export.tooLarge');
    }
    if (error.code === 'RATE_LIMITED') {
      const minutes = Math.max(1, Math.ceil((error.retryAfterSec ?? 60) / 60));
      return minutes === 1
        ? t('reports.export.rateLimitedOne')
        : t('reports.export.rateLimited', { minutes });
    }
  }
  return t('reports.export.failed');
}
