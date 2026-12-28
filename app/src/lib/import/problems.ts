import { ApiError } from '../api/error.ts';
import { t } from '../i18n/index.ts';

/** The biggest file the api takes (the web says the same: 5 MB). */
export const MAX_FILE_BYTES = 5 * 1024 * 1024;

/** The app refused the file before sending it. */
export class FileTooLarge extends Error {
  constructor() {
    super('file_too_large');
    this.name = 'FileTooLarge';
  }
}

/** The file could not be opened on the phone (moved, deleted, no permission). */
export class FileUnreadable extends Error {
  constructor() {
    super('pick_failed');
    this.name = 'FileUnreadable';
  }
}

/** The upload ran for a long time and then broke: the api cuts a request that takes more than about 30 seconds (M22-15). */
export class UploadTooSlow extends Error {
  constructor() {
    super('upload_too_slow');
    this.name = 'UploadTooSlow';
  }
}

const REASONS = [
  'no_contact_column',
  'encrypted',
  'unreadable',
  'too_many_rows',
  'too_many_columns',
  'file_too_large',
  'cell_too_long',
  'unclosed_quote',
  'empty',
] as const;
type Reason = (typeof REASONS)[number];
const isReason = (v: unknown): v is Reason => (REASONS as readonly string[]).includes(v as string);

export type Problem = { title: string; text: string };

/** What the person reads when staging a file fails: the web's own reason, or "could not send". */
export function stageProblem(error: unknown): Problem {
  const title = t('integrations.import.problemTitle');
  if (error instanceof FileTooLarge)
    return { title, text: t('integrations.import.problem.file_too_large') };
  if (error instanceof FileUnreadable) return { title, text: t('integrations.import.pickFailed') };
  if (error instanceof UploadTooSlow)
    return { title, text: t('integrations.import.uploadTooSlow') };
  if (error instanceof ApiError && error.kind === 'api') {
    if (error.code === 'VALIDATION' && isReason(error.details?.reason)) {
      return { title, text: t(`integrations.import.problem.${error.details.reason}`) };
    }
    if (error.code === 'RATE_LIMITED') return { title, text: rateLimitedText(error) };
  }
  return { title, text: t('integrations.import.uploadFailed') };
}

function rateLimitedText(error: ApiError): string {
  const minutes = Math.max(1, Math.ceil((error.retryAfterSec ?? 60) / 60));
  return minutes === 1
    ? t('integrations.import.rateLimitedOne')
    : t('integrations.import.rateLimited', { minutes });
}

/** What the person reads when Start fails for a reason other than a dropped connection. */
export function startProblemText(error: unknown): string {
  if (error instanceof ApiError && error.kind === 'api' && error.code === 'RATE_LIMITED') {
    return rateLimitedText(error);
  }
  return t('integrations.import.startFailed');
}
