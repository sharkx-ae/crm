import { ApiError } from '../api/error.ts';
import { saveErrorMessage } from '../api/error-message.ts';
import { t } from '../i18n/index.ts';

/** What the person reads when the password step fails. A wrong password and an unknown email read the same. */
export function signInError(error: unknown): string {
  if (error instanceof ApiError && error.kind === 'api') {
    if (error.code === 'UNAUTHENTICATED') return t('auth.signIn.wrongCredentials');
    if (error.code === 'RATE_LIMITED') {
      const minutes = Math.max(1, Math.ceil((error.retryAfterSec ?? 60) / 60));
      return t('auth.signIn.locked', { minutes });
    }
  }
  return saveErrorMessage(error, t('auth.failed'));
}

/** The code step: the api says how many tries are left, or that a new code is needed (details of VALIDATION). */
export function codeError(error: unknown): { message: string; needNewCode: boolean } {
  if (error instanceof ApiError && error.kind === 'api') {
    if (error.code === 'VALIDATION') {
      const d = error.details ?? {};
      if (d.expired === true) return { message: t('auth.code.expired'), needNewCode: true };
      if (d.needNewCode === true) return { message: t('auth.code.needNew'), needNewCode: true };
      if (typeof d.attemptsLeft === 'number' && d.attemptsLeft > 0) {
        return { message: t('auth.code.wrongLeft', { n: d.attemptsLeft }), needNewCode: false };
      }
      return { message: t('auth.code.wrong'), needNewCode: false };
    }
    if (error.code === 'RATE_LIMITED') {
      return { message: saveErrorMessage(error, t('auth.failed')), needNewCode: false };
    }
  }
  return { message: saveErrorMessage(error, t('auth.failed')), needNewCode: false };
}
