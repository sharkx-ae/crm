import { getLocale, getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';
import type { ProjectsHomeResponse } from '../../contracts/projects.ts';
import { zoneLabel } from '../../lib/i18n/format.ts';
import type { Locale } from '../../lib/i18n/routing.ts';
import { Card, CardToolbar } from '../ui/card.tsx';
import { EmptyState } from '../ui/empty-state.tsx';
import { Kpi, KpiStrip } from '../ui/kpi.tsx';
import { ClientsSearch } from './clients-search.tsx';
import { ClientsTable } from './clients-table.tsx';

/**
 * Clients home (mockup viewClients): the KPI strip on the canvas, then one flush card whose toolbar holds the search at
 * the inline start and the page's one action ("Add client") at the inline end, then the table.
 */
export async function ClientsHome({
  data,
  searching,
  canCreate,
  canDelete = false,
  canEdit = false,
  action,
}: {
  data: ProjectsHomeResponse;
  searching: boolean;
  canCreate: boolean;
  /** `project.delete` (super admin): the row's Delete button. */
  canDelete?: boolean;
  /** `project.update` (staff): the row's Edit button. */
  canEdit?: boolean;
  /** The primary action (Add client), super admin only. */
  action?: ReactNode;
}) {
  const t = await getTranslations('projects.home');
  // Each client's own time zone, labelled (F13a): its numbers count "today" from its own midnight.
  const locale = (await getLocale()) as Locale;
  const now = new Date();
  const { totals, rows } = data;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 rail:gap-4">
      <KpiStrip>
        <Kpi label={t('kpi.newToday')} value={totals.newToday} />
        <Kpi label={t('kpi.unreplied')} value={totals.unreplied} />
        <Kpi label={t('kpi.overdue')} value={totals.overdue} />
        <Kpi label={t('kpi.toFix')} value={totals.toFix} hot={totals.toFix > 0} />
      </KpiStrip>

      <Card flush fill>
        <CardToolbar>
          <ClientsSearch />
          {action ? <div className="ms-auto flex-none">{action}</div> : null}
        </CardToolbar>
        {rows.length === 0 ? (
          searching ? (
            <EmptyState title={t('noMatchTitle')} body={t('noMatchBody')} />
          ) : (
            <EmptyState title={t('emptyTitle')} body={canCreate ? t('emptyBody') : undefined} />
          )
        ) : (
          <ClientsTable
            canDelete={canDelete}
            canEdit={canEdit}
            items={rows.map((row) => ({
              row,
              place: t('place', {
                city: row.city ?? '',
                industry: row.industry ?? '',
                zone: zoneLabel(row.timezone, locale, now),
              }),
            }))}
          />
        )}
      </Card>
    </div>
  );
}
