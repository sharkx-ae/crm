import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import type { OverviewResponse } from '../../contracts/reports.ts';
import { cx } from '../../lib/cx.ts';
import { EMPTY, type Formatter } from '../../lib/i18n/format.ts';
import { Link } from '../../lib/i18n/navigation.ts';
import { StatusChip } from '../leads/leads-table.tsx';
import { Icon } from '../ui/icons.tsx';

// The Overview's extra panels (R13): recent leads and the staff "Needs attention" pills. Plain sync components with no state, so the page renders them on the server. Every table
// is a real table from 640px and stacks as cards under it, so a phone never scrolls sideways.

type Data = OverviewResponse;

/** A panel title with an optional quiet caption on the end side. */
export function PanelHead({ title, caption }: { title: string; caption?: ReactNode }) {
  return (
    <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
      <h2 className="m-0 font-heading text-section">{title}</h2>
      {caption ? <span className="text-label text-role-ink-muted">{caption}</span> : null}
    </div>
  );
}

const TH =
  'yan-label whitespace-nowrap bg-yan-indigo px-3 py-2.5 text-[11px] text-white first:rounded-s-[10px] last:rounded-e-[10px]';
const TD = 'border-b border-role-line px-3 py-2.5 align-middle';

// ---------------------------------------------------------------------------------------------------------------
// Recent leads

export function RecentLeads({
  rows,
  projectId,
  format,
}: {
  rows: Data['recent'];
  projectId: string;
  format: Formatter;
}) {
  const t = useTranslations('reports.overview');
  const tSource = useTranslations('common.source');
  const tAgo = useTranslations('common.ago');
  const hrefOf = (id: string) => `/p/${projectId}/leads?lead=${id}`;
  const nameOf = (n: string | null) => n?.trim() || t('recent.unnamed');
  const received = (iso: string) => format.ago(iso, tAgo);

  return (
    <div data-part="recent-leads">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <h2 className="m-0 font-heading text-section">{t('recent.title')}</h2>
        <Link
          href={`/p/${projectId}/leads`}
          className="focus-ring inline-flex min-h-11 items-center gap-1 rounded-field text-role-link sm:min-h-0"
        >
          {t('recent.viewAll')}
          <Icon name="right" size="sm" flip />
        </Link>
      </div>
      {rows.length === 0 ? (
        <p className="m-0 text-role-ink-muted">{t('recent.empty')}</p>
      ) : (
        <>
          <table
            aria-label={t('recent.title')}
            className="w-full border-collapse text-body max-sm:hidden"
          >
            <thead>
              <tr>
                {(['name', 'source', 'campaign', 'status', 'received'] as const).map((k) => (
                  <th key={k} scope="col" className={cx(TH, 'text-start')}>
                    {t(`recent.col.${k}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="hover:bg-role-hover">
                  <th scope="row" className={cx(TD, 'text-start font-normal')}>
                    <Link
                      href={hrefOf(r.id)}
                      className="focus-ring rounded-field font-heading text-inherit no-underline hover:underline"
                    >
                      {nameOf(r.name)}
                    </Link>
                  </th>
                  <td className={TD}>{tSource(r.source)}</td>
                  <td className={cx(TD, 'max-w-[22ch] truncate')}>{r.campaign?.trim() || EMPTY}</td>
                  <td className={TD}>
                    <StatusChip status={r.status} />
                  </td>
                  <td className={cx(TD, 'whitespace-nowrap text-role-ink-muted')}>
                    {received(r.createdAt)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <ul
            className="m-0 flex list-none flex-col gap-2 p-0 sm:hidden"
            aria-label={t('recent.title')}
          >
            {rows.map((r) => (
              <li key={r.id} className="rounded-field border border-role-line">
                <Link
                  href={hrefOf(r.id)}
                  className="focus-ring flex min-h-11 flex-col gap-1.5 rounded-field p-3 text-inherit no-underline"
                >
                  <span className="flex items-center justify-between gap-2">
                    <span className="min-w-0 truncate font-heading">{nameOf(r.name)}</span>
                    <StatusChip status={r.status} />
                  </span>
                  <span className="text-label text-role-ink-muted">
                    {tSource(r.source)}
                    {r.campaign?.trim() ? ` · ${r.campaign.trim()}` : ''}
                    {` · ${received(r.createdAt)}`}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// Needs attention (staff)

export function NeedsAttention({
  attention,
  projectId,
}: {
  attention: { slowReplies: number; overdueTasks: number };
  projectId: string;
}) {
  const t = useTranslations('reports.overview');
  const items = [
    {
      key: 'slow',
      n: attention.slowReplies,
      href: `/p/${projectId}/leads?tab=unreviewed`,
      text: t('attention.slow', { n: attention.slowReplies }),
    },
    {
      key: 'overdue',
      n: attention.overdueTasks,
      href: `/p/${projectId}/tasks`,
      text: t('attention.overdue', { n: attention.overdueTasks }),
    },
  ];
  // Slim pills in the header row, not a card: "Needs attention" is the list's own label.
  return (
    <ul
      aria-label={t('attention.title')}
      data-part="needs-attention"
      className="m-0 flex min-w-0 list-none flex-wrap gap-2 p-0"
    >
      {items.map((i) => (
        <li key={i.key} className="min-w-0" data-attention={i.key}>
          <Link
            href={i.href}
            className="focus-ring inline-flex min-h-8 items-center gap-2 rounded-full border border-role-line px-3 py-1 text-role-ink no-underline transition-colors duration-150 hover:bg-role-hover"
          >
            <span
              aria-hidden="true"
              className={cx(
                'size-2 flex-none rounded-full',
                i.n > 0 ? 'bg-yan-rose' : 'bg-yan-blue',
              )}
            />
            <span className="min-w-0">{i.text}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
