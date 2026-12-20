import { useFormatter, useTranslations } from 'next-intl';
import type { ConversionEventRow, ConversionEventsPage } from '../../contracts/conversion.ts';
import { Link } from '../../lib/i18n/navigation.ts';
import { UserText } from '../ui/bidi.tsx';
import { Card } from '../ui/card.tsx';
import { Chip, type ChipTone } from '../ui/chip.tsx';
import { EmptyState } from '../ui/empty-state.tsx';
import { Table, Td, Th } from '../ui/table.tsx';

// Settings → Conversion feedback (F11.5, staff). Read-only: the log of what was sent to the ad platform. The filter and
// "Older events" are plain links, so the URL is the state and the page needs no client code.
export const STATE_FILTERS = ['all', 'pending', 'retrying', 'sent', 'failed', 'skipped'] as const;
export type StateFilter = (typeof STATE_FILTERS)[number];

const TONE: Record<ConversionEventRow['state'], ChipTone> = {
  sent: 'ok',
  pending: 'warn',
  retrying: 'warn',
  failed: 'bad',
  skipped: 'off',
};
const KNOWN_ERRORS = new Set([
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
]);

export function ConversionLog({
  projectId,
  page,
  state,
  cursor,
}: {
  projectId: string;
  page: ConversionEventsPage;
  state: StateFilter;
  /** True when this page was reached through "Older events". */
  cursor: boolean;
}) {
  const t = useTranslations('conversion');
  const f = useFormatter();
  const base = `/p/${projectId}/settings/conversion`;
  const href = (s: StateFilter, c?: string) => {
    const q = new URLSearchParams();
    if (s !== 'all') q.set('state', s);
    if (c) q.set('cursor', c);
    const qs = q.toString();
    return qs ? `${base}?${qs}` : base;
  };
  const detail = (e: ConversionEventRow): string => {
    if (!e.error) return '';
    if (KNOWN_ERRORS.has(e.error)) return t(`error.${e.error}` as 'error.network');
    return t('error.other', { code: e.error });
  };
  const when = (iso: string) =>
    f.dateTime(new Date(iso), { dateStyle: 'medium', timeStyle: 'short' });

  return (
    <Card flush>
      <div className="px-4 pt-4 pb-3 rail:px-6 rail:pt-6">
        <h2 className="font-heading text-section text-role-ink">{t('title')}</h2>
        <p className="mt-1 text-role-ink-muted">{t('help')}</p>
        <nav aria-label={t('filterLabel')} className="mt-4 flex flex-wrap gap-2">
          {STATE_FILTERS.map((s) => (
            <Link
              key={s}
              href={href(s)}
              aria-current={s === state ? 'true' : undefined}
              className="focus-ring rounded-btn px-3 py-1.5 font-label text-label text-role-ink-muted no-underline shadow-[inset_0_0_0_1px_var(--color-role-line)] hover:text-role-ink aria-[current=true]:bg-yan-indigo aria-[current=true]:text-white"
            >
              {t(`filter.${s}`)}
            </Link>
          ))}
        </nav>
      </div>
      {page.items.length === 0 ? (
        <EmptyState
          title={t('emptyTitle')}
          body={state === 'all' ? t('emptyBody') : t('emptyFiltered')}
        />
      ) : (
        <div className="hidden md:block">
          <Table aria-label={t('tableLabel')}>
            <thead>
              <tr>
                <Th>{t('col.lead')}</Th>
                <Th>{t('col.status')}</Th>
                <Th>{t('col.platform')}</Th>
                <Th>{t('col.state')}</Th>
                <Th num>{t('col.attempts')}</Th>
                <Th>{t('col.detail')}</Th>
                <Th>{t('col.when')}</Th>
                <Th>{t('col.sent')}</Th>
              </tr>
            </thead>
            <tbody>
              {page.items.map((e) => (
                <tr key={e.id}>
                  <Td strong>
                    {e.leadName ? (
                      <UserText>{e.leadName}</UserText>
                    ) : (
                      t('unnamed', { id: e.leadId.slice(0, 8) })
                    )}
                  </Td>
                  <Td>{t(`status.${e.status}`)}</Td>
                  <Td>{t(`platform.${e.platform}`)}</Td>
                  <Td>
                    <Chip tone={TONE[e.state]}>{t(`state.${e.state}`)}</Chip>
                  </Td>
                  <Td num>{e.attempts}</Td>
                  <Td>{detail(e)}</Td>
                  <Td>{when(e.createdAt)}</Td>
                  <Td>{e.sentAt ? when(e.sentAt) : ''}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </div>
      )}
      {page.items.length > 0 ? (
        <ul aria-label={t('logCards')} className="m-0 flex list-none flex-col p-0 md:hidden">
          {page.items.map((e) => (
            <li key={e.id} className="flex flex-col gap-1.5 border-t border-role-line px-4 py-3">
              <div className="flex items-center justify-between gap-2">
                <span className="min-w-0 truncate font-heading">
                  {e.leadName ? (
                    <UserText>{e.leadName}</UserText>
                  ) : (
                    t('unnamed', { id: e.leadId.slice(0, 8) })
                  )}
                </span>
                <Chip tone={TONE[e.state]}>{t(`state.${e.state}`)}</Chip>
              </div>
              <p className="m-0 text-label text-role-ink-muted">
                {t(`status.${e.status}`)} · {t(`platform.${e.platform}`)} · {when(e.createdAt)}
              </p>
              {detail(e) ? <p className="m-0 text-label text-role-ink">{detail(e)}</p> : null}
            </li>
          ))}
        </ul>
      ) : null}
      {page.nextCursor || cursor ? (
        <div className="flex gap-4 border-t border-role-line px-4 py-3 rail:px-6">
          {cursor ? (
            <Link href={href(state)} className="focus-ring rounded-md font-label text-role-accent">
              {t('newest')}
            </Link>
          ) : null}
          {page.nextCursor ? (
            <Link
              href={href(state, page.nextCursor)}
              className="focus-ring rounded-md font-label text-role-accent"
            >
              {t('older')}
            </Link>
          ) : null}
        </div>
      ) : null}
    </Card>
  );
}
