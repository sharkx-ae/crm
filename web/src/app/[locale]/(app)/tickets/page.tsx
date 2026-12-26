import { setRequestLocale } from 'next-intl/server';
import { ScopedMessages } from '../../../../components/i18n/scoped-messages.tsx';
import { TicketsScreen } from '../../../../components/tickets/tickets-screen.tsx';
import { AGENCY_ZONE } from '../../../../lib/audit-url.ts';
import { getProjectOptions } from '../../../../lib/data/projects.ts';
import { getTicket, getTickets } from '../../../../lib/data/tickets.ts';
import { guardRoute } from '../../../../lib/nav/guard.ts';
import { parseTicketsAddress } from '../../../../lib/tickets-url.ts';

// Support tickets of every client project (R19, staff). Times are in the agency's zone.
export default async function TicketsPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  await guardRoute('tickets');
  const raw = await searchParams;
  const { filters: asked, ticketId, ticketProject } = parseTicketsAddress(raw, 'open');
  const open = ticketId && ticketProject ? { id: ticketId, projectId: ticketProject } : null;
  const [{ data, filters }, detail, projects] = await Promise.all([
    getTickets(asked.project, asked),
    open ? getTicket(open) : null,
    getProjectOptions(),
  ]);
  return (
    <ScopedMessages modules={['tickets']}>
      <TicketsScreen
        projectId=""
        projects={projects.map(({ id, name }) => ({ id, name }))}
        data={data}
        filters={filters}
        pageClamped={filters.page !== asked.page}
        home="open"
        canCreate={false}
        timeZone={AGENCY_ZONE}
        open={open}
        detail={detail}
      />
    </ScopedMessages>
  );
}
