'use client';

import dynamic from 'next/dynamic';
import { useTranslations } from 'next-intl';
import { useEffect, useState, useTransition } from 'react';
import type { Me } from '../../contracts/auth.ts';
import type { LeadDetail, LeadsPage } from '../../contracts/leads.ts';
import { usePathname, useRouter } from '../../lib/i18n/navigation.ts';
import { type LeadFilters, leadsSearch } from '../../lib/leads-url.ts';
import { useEventsRefresh } from '../../lib/use-events-refresh.ts';
import { useToast } from '../ui/toast.tsx';
import { ClientMarkCell } from './client-mark-cell.tsx';
import { DeleteLeadModal, type DeleteTarget } from './delete-lead-modal.tsx';
import { ExportButton } from './export-button.tsx';

const LeadDrawer = dynamic(() => import('./lead-drawer.tsx').then((m) => m.LeadDrawer));

import { LeadOverlayProvider, useLeadPatch } from './lead-overlay.tsx';
import { LeadsScreen } from './leads-screen.tsx';
import { RefreshPauseProvider, useRefreshPaused } from './refresh-pause.tsx';

const REFRESH_MS = 5000;

/**
 * The client side of the Leads page: the address is the state (filters and the open lead), the page re-renders on
 * the server, and the data refreshes itself every 5 s (F4b D2). The server page passes everything in as props.
 */
export function LeadsWorkspace(props: {
  me: Me;
  projectId: string;
  data: LeadsPage;
  filters: LeadFilters;
  /** The lead the address names, when it exists; the drawer shows it. */
  detail: LeadDetail | null;
  /** The address named a lead that is gone: say so once and drop it from the address. */
  leadMissing: boolean;
  /** The address asked for a page past the end: `filters` already holds the last page; fix the address. */
  pageClamped: boolean;
  leadId: string | null;
  /** The drawer's edit form is open (the address says `edit=1`). */
  editing: boolean;
}) {
  return (
    <RefreshPauseProvider>
      <LeadOverlayProvider data={props.data} detail={props.detail}>
        {(shown) => <Workspace {...props} data={shown.data} detail={shown.detail} />}
      </LeadOverlayProvider>
    </RefreshPauseProvider>
  );
}

function Workspace({
  me,
  projectId,
  data,
  filters,
  detail,
  leadMissing,
  pageClamped,
  leadId,
  editing,
}: {
  me: Me;
  projectId: string;
  data: LeadsPage;
  filters: LeadFilters;
  detail: LeadDetail | null;
  leadMissing: boolean;
  pageClamped: boolean;
  leadId: string | null;
  editing: boolean;
}) {
  const t = useTranslations('leads');
  const router = useRouter();
  const pathname = usePathname();
  const { toast } = useToast();
  const [pending, start] = useTransition();
  const heldByAction = useRefreshPaused();
  // Closing answers at once: the address updates and the page re-renders on the server, which takes a moment, so the
  // drawer is hidden here first (until the address stops naming this lead).
  const [dismissed, setDismissed] = useState<string | null>(null);
  useEffect(() => {
    if (!leadId) setDismissed(null);
  }, [leadId]);

  // Deleting (L7): one confirmation for the table's kebab and the drawer's.
  const [deleting, setDeleting] = useState<DeleteTarget | null>(null);
  const overlay = useLeadPatch();

  const go = (change: Partial<LeadFilters> & { lead?: string | null; edit?: boolean }) =>
    start(() =>
      router.replace(`${pathname}${leadsSearch(filters, change, leadId, editing)}`, {
        scroll: false,
      }),
    );

  const deleted = (id: string) => {
    overlay.patch(id, undefined, { deleted: true });
    setDeleting(null);
    if (id === leadId) {
      // The address change re-renders the page by itself; a refresh on top of it could land while the address still
      // names the lead and show "no longer available" right after "Lead deleted".
      setDismissed(id);
      go({ lead: null });
    } else {
      router.refresh();
    }
  };

  useEventsRefresh({
    intervalMs: REFRESH_MS,
    paused: pending || heldByAction,
    acceptKinds: ['lead', 'task'],
    onRefresh: () => start(() => router.refresh()),
  });

  // Once per missing lead: after the replace the address no longer names it.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when a missing lead appears, not on every filter change
  useEffect(() => {
    if (!leadMissing) return;
    // A lead this person just deleted from its own drawer is not news: only fix the address.
    if (leadId !== dismissed) toast(t('toast.gone'), { tone: 'error' });
    router.replace(`${pathname}${leadsSearch(filters, { lead: null }, leadId)}`, { scroll: false });
  }, [leadMissing, leadId]);

  // The server already rendered the last page; make the address say so (once, without a new history entry).
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when a clamp happens, not on every filter change
  useEffect(() => {
    if (pageClamped)
      router.replace(`${pathname}${leadsSearch(filters, {}, leadId)}`, { scroll: false });
  }, [pageClamped]);

  const client = data.view === 'client';
  let anchored = false;

  return (
    <>
      {client ? (
        <p className="flex-none text-role-ink-muted">
          {t('waitingLine', { n: data.counts.unreviewed, total: data.counts.all })}
        </p>
      ) : null}
      <LeadsScreen
        data={data}
        filters={filters}
        onChange={go}
        hrefFor={(id) => `${pathname}${leadsSearch(filters, { lead: id }, leadId, editing)}`}
        actions={<ExportButton me={me} projectId={projectId} filters={filters} />}
        pageHref={(page) => `${pathname}${leadsSearch(filters, { page }, leadId, editing)}`}
        // A client marks from the table (mockup `markInline`): only a lead still waiting shows the buttons.
        renderMark={
          client
            ? (row) => {
                const tourAnchor = !anchored && row.status === 'new';
                if (tourAnchor) anchored = true;
                return <ClientMarkCell row={row} projectId={projectId} tourAnchor={tourAnchor} />;
              }
            : undefined
        }
        // The staff kebab (L7). Edit opens the drawer on that lead with its form; Delete asks first.
        rowActions={
          client
            ? undefined
            : {
                onEdit: (row) => go({ lead: row.id, edit: true }),
                onDelete: (row) =>
                  setDeleting({
                    id: row.id,
                    label: row.name ?? row.phoneDisplay ?? t('unnamed'),
                  }),
              }
        }
      />
      {detail && detail.lead.id !== dismissed ? (
        <LeadDrawer
          key={detail.lead.id}
          detail={detail}
          projectId={projectId}
          editing={editing}
          onEditingChange={client ? undefined : (next) => go({ edit: next })}
          onDelete={client ? undefined : setDeleting}
          onClose={() => {
            setDismissed(detail.lead.id);
            go({ lead: null });
          }}
        />
      ) : null}
      <DeleteLeadModal
        target={deleting}
        projectId={projectId}
        onClose={() => setDeleting(null)}
        onDeleted={deleted}
      />
    </>
  );
}
