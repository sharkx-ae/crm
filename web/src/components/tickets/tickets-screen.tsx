'use client';

import dynamic from 'next/dynamic';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useMemo, useState, useTransition } from 'react';
import type { TicketDetail, TicketRow, TicketsPage } from '../../contracts/tickets.ts';
import { TICKET_STATUSES } from '../../lib/constants.ts';
import { createFormat } from '../../lib/i18n/format.ts';
import { Link, usePathname, useRouter } from '../../lib/i18n/navigation.ts';
import type { Locale } from '../../lib/i18n/routing.ts';
import { SLOW_POLL_MS } from '../../lib/inbox/signal.ts';
import {
  type OpenTicket,
  type TicketFilters,
  type TicketTab,
  ticketsSearch,
} from '../../lib/tickets-url.ts';
import { useEventsRefresh } from '../../lib/use-events-refresh.ts';
import { UserText } from '../ui/bidi.tsx';
import { Button } from '../ui/button.tsx';
import { Card } from '../ui/card.tsx';
import { ClickRow } from '../ui/click-row.tsx';
import { EmptyState } from '../ui/empty-state.tsx';
import { PageActions } from '../ui/page-actions.tsx';
import { Pagination } from '../ui/pagination.tsx';
import { Select } from '../ui/select.tsx';
import { Table, Td, Th } from '../ui/table.tsx';
import { Tabs, TabsList, TabsPanel, TabsTrigger } from '../ui/tabs.tsx';
import { useToast } from '../ui/toast.tsx';
import { TicketForm } from './ticket-form.tsx';
import { TicketStatusChip } from './ticket-status-chip.tsx';

const TicketDrawer = dynamic(() => import('./ticket-drawer.tsx').then((m) => m.TicketDrawer));

/**
 * Support tickets (R19). Inside a client project: its tickets, and for a client user the New ticket form. In the agency
 * (`projects` given): every client project's, with a project column and filter. The address is the state.
 */
export function TicketsScreen({
  projectId,
  projects,
  data,
  filters,
  pageClamped,
  home,
  canCreate,
  timeZone,
  open,
  detail,
}: {
  /** The open client project; '' in the agency list. */
  projectId: string;
  /** Agency list only: the choices of the project filter. */
  projects?: readonly { id: string; name: string }[];
  data: TicketsPage;
  filters: TicketFilters;
  /** The address asked for a page past the end: `filters` already holds the last page; fix the address. */
  pageClamped: boolean;
  /** The tab shown with no `status` in the address. */
  home: TicketTab;
  canCreate: boolean;
  timeZone: string;
  /** The ticket the address names. */
  open: OpenTicket | null;
  /** That ticket, or null when it is gone. */
  detail: TicketDetail | null;
}) {
  const t = useTranslations('tickets');
  const tAgo = useTranslations('common.ago');
  const locale = useLocale() as Locale;
  const router = useRouter();
  const pathname = usePathname();
  const { toast } = useToast();
  const [pending, start] = useTransition();
  const [creating, setCreating] = useState(false);
  const format = useMemo(() => createFormat({ locale, timeZone }), [locale, timeZone]);
  const agency = projects !== undefined;

  const openState = open && (agency ? open : { id: open.id });
  const hrefFor = (change: Partial<TicketFilters>, ticket: Parameters<typeof ticketsSearch>[3]) =>
    `${pathname}${ticketsSearch(filters, home, change, ticket)}`;
  const go = (change: Partial<TicketFilters>) =>
    start(() => router.replace(hrefFor(change, null), { scroll: false }));
  const ticketHref = (r: TicketRow) =>
    hrefFor({}, agency ? { id: r.id, projectId: r.projectId } : { id: r.id });

  // A new ticket and a status change both write a `notification` change (R19 S3).
  useEventsRefresh({
    intervalMs: SLOW_POLL_MS,
    paused: pending || creating,
    acceptKinds: ['notification'],
    onRefresh: () => start(() => router.refresh()),
  });

  const missing = open !== null && detail === null;
  // biome-ignore lint/correctness/useExhaustiveDependencies: once per missing ticket, not on every filter change
  useEffect(() => {
    if (!missing) return;
    toast(t('toast.gone'), { tone: 'error' });
    router.replace(hrefFor({}, null), { scroll: false });
  }, [missing, open?.id]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when a clamp happens
  useEffect(() => {
    if (pageClamped) router.replace(hrefFor({}, openState), { scroll: false });
  }, [pageClamped]);

  const { counts } = data;
  const everything = counts.open + counts.in_progress + counts.resolved;
  const tabs: { value: TicketTab; label: string; n: number }[] = [
    ...TICKET_STATUSES.map((s) => ({ value: s, label: t(`status.${s}`), n: counts[s] })),
    { value: 'all', label: t('all'), n: everything },
  ];

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 rail:gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <Tabs
          value={filters.tab}
          onValueChange={(next) => go({ tab: next as TicketTab })}
          className="min-w-0 flex-1"
        >
          <TabsList label={t('tabs')}>
            {tabs.map((tab) => (
              <TabsTrigger key={tab.value} value={tab.value} count={format.number(tab.n)}>
                {tab.label}
              </TabsTrigger>
            ))}
          </TabsList>
          <TabsPanel value={filters.tab}>{null}</TabsPanel>
        </Tabs>
        {agency || canCreate ? (
          <PageActions>
            {agency ? (
              <Select
                size="sm"
                fit
                aria-label={t('project')}
                value={filters.project}
                onValueChange={(project) => go({ project })}
                options={[
                  { value: '', label: t('allProjects') },
                  ...projects.map((p) => ({ value: p.id, label: p.name })),
                ]}
              />
            ) : null}
            {canCreate ? (
              <Button variant="primary" icon="plus" onClick={() => setCreating(true)}>
                {t('add')}
              </Button>
            ) : null}
          </PageActions>
        ) : null}
      </div>

      <Card flush fill>
        {data.rows.length === 0 ? (
          <EmptyState
            title={everything === 0 ? t('empty.none') : t('empty.tab')}
            body={everything === 0 && canCreate ? t('empty.noneClient') : undefined}
          />
        ) : (
          <>
            <Table aria-label={t('label')}>
              <thead>
                <tr>
                  <Th>{t('col.subject')}</Th>
                  {agency ? <Th>{t('col.project')}</Th> : null}
                  <Th>{t('col.status')}</Th>
                  <Th>{t('col.raisedBy')}</Th>
                  <Th num>{t('col.raised')}</Th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map((r) => (
                  <ClickRow key={r.id} href={ticketHref(r)}>
                    <Td strong>
                      <Link
                        href={ticketHref(r)}
                        aria-label={t('openTicket', { subject: r.subject })}
                        title={r.subject}
                        className="focus-ring block max-w-[48ch] truncate rounded-md text-role-ink no-underline"
                      >
                        <UserText>{r.subject}</UserText>
                      </Link>
                    </Td>
                    {agency ? (
                      <Td>
                        <UserText>{r.projectName}</UserText>
                      </Td>
                    ) : null}
                    <Td>
                      <TicketStatusChip status={r.status} />
                    </Td>
                    <Td>
                      {r.createdByName ? (
                        <UserText>{r.createdByName}</UserText>
                      ) : (
                        <span className="text-role-ink-muted">{t('formerUser')}</span>
                      )}
                    </Td>
                    <Td num title={format.dateTime(r.createdAt)}>
                      {format.ago(r.createdAt, tAgo)}
                    </Td>
                  </ClickRow>
                ))}
              </tbody>
            </Table>
            <Pagination
              page={filters.page}
              size={filters.size}
              total={data.total}
              shown={data.rows.length}
              hrefFor={(page) => hrefFor({ page }, null)}
              onSizeChange={(size) => go({ size: size as TicketFilters['size'] })}
            />
          </>
        )}
      </Card>

      {canCreate ? (
        <TicketForm
          open={creating}
          onOpenChange={setCreating}
          projectId={projectId}
          // Back to the first page of the home tab (All), where the new ticket is the first row.
          onSent={() =>
            start(() => {
              router.replace(pathname, { scroll: false });
              router.refresh();
            })
          }
        />
      ) : null}
      {detail ? (
        <TicketDrawer
          key={detail.ticket.id}
          detail={detail}
          when={format.dateTime}
          onClose={() => go({})}
          onMarked={() => start(() => router.refresh())}
        />
      ) : null}
    </div>
  );
}
