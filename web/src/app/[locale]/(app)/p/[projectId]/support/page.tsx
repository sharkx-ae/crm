import { setRequestLocale } from 'next-intl/server';
import { ScopedMessages } from '../../../../../../components/i18n/scoped-messages.tsx';
import { TicketsScreen } from '../../../../../../components/tickets/tickets-screen.tsx';
import { can } from '../../../../../../lib/constants.ts';
import { getProject } from '../../../../../../lib/data/projects.ts';
import { getTicket, getTickets } from '../../../../../../lib/data/tickets.ts';
import { guardRoute } from '../../../../../../lib/nav/guard.ts';
import { parseTicketsAddress } from '../../../../../../lib/tickets-url.ts';

// Support (R19): one client project's tickets. A client user raises them here; staff mark them.
export default async function SupportPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string; projectId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { locale, projectId } = await params;
  setRequestLocale(locale);
  const me = await guardRoute('support', projectId);
  const home = me.role === 'client' ? 'all' : 'open';
  const { filters: asked, ticketId } = parseTicketsAddress(await searchParams, home);
  const open = ticketId ? { id: ticketId, projectId } : null;
  const [{ data, filters }, detail, project] = await Promise.all([
    getTickets(projectId, asked),
    open ? getTicket(open) : null,
    getProject(projectId),
  ]);
  return (
    <ScopedMessages modules={['tickets']}>
      <TicketsScreen
        projectId={projectId}
        data={data}
        filters={filters}
        pageClamped={filters.page !== asked.page}
        home={home}
        canCreate={can(me, 'ticket.create', projectId)}
        timeZone={project?.timezone ?? 'UTC'}
        open={open}
        detail={detail}
      />
    </ScopedMessages>
  );
}
