import type { ConversionEventRow } from '../../contracts/conversion.ts';
import { t } from '../i18n/index.ts';

// The log's words (M17 S3), the web's own.

export const STATE_FILTERS = ['all', 'pending', 'retrying', 'sent', 'failed', 'skipped'] as const;
export type StateFilter = (typeof STATE_FILTERS)[number];

export const stateQuery = (f: StateFilter) => (f === 'all' ? undefined : f);

/** One list per client project and filter: the rows of one are never shown under another. */
export const logKey = (projectId: string, f: StateFilter): string => `${projectId}|${f}`;

/** What stands before the word of a state: a check, the danger icon of the mockup, or (null) a dot. */
export const stateIcon = (state: ConversionEventRow['state']): 'check' | 'alert' | null =>
  state === 'sent' ? 'check' : state === 'failed' ? 'alert' : null;

const KNOWN = [
  'no dataset',
  'no identifier',
  'test lead',
  'mapping disabled',
  'lead_missing',
  'attempts_exhausted',
  'event_too_old',
  'no google account',
  'no conversion action',
  'conversion_action_missing',
  'google_revoked',
  'google_refused',
  'network',
  'unexpected',
  // The api's mark on a row it is sending at this moment: not an answer of the platform.
  'in_flight',
] as const;

/** The reason in plain words, or '' when there is none. */
export function reasonText(error: string | null): string {
  if (!error) return '';
  const known = KNOWN.find((k) => k === error);
  return known ? t(`conversion.error.${known}`) : t('conversion.error.other', { code: error });
}

export const leadTitle = (row: Pick<ConversionEventRow, 'leadId' | 'leadName'>): string =>
  row.leadName || t('conversion.unnamed', { id: row.leadId.slice(0, 8) });
