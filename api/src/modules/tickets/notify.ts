import { and, eq, inArray } from 'drizzle-orm';
import type { Locale } from '../../contracts/common.ts';
import type { TicketRow } from '../../contracts/tickets.ts';
import { getApiEnv } from '../../lib/env.ts';
import { reportError } from '../../lib/errors/index.ts';
import { appLink } from '../../lib/links.ts';
import { enqueue } from '../../lib/queue/index.ts';
import type { Tx } from '../../lib/tenant/index.ts';
import { projectMembers } from '../../lib/tenant/schema.ts';
import { users } from '../auth/schema.ts';

export type Person = { id: string; email: string; locale: Locale };
const person = { id: users.id, email: users.email, locale: users.locale };

/** Every active manager and the super admin. */
export const activeStaff = (tx: Tx): Promise<Person[]> =>
  tx
    .select(person)
    .from(users)
    .where(and(inArray(users.role, ['manager', 'super_admin']), eq(users.status, 'active')));

/** This client user, if active and still in the project (R17: they may have been removed from it). */
export async function activeMember(
  tx: Tx,
  projectId: string,
  userId: string,
): Promise<Person | null> {
  const [row] = await tx
    .select(person)
    .from(projectMembers)
    .innerJoin(users, eq(users.id, projectMembers.userId))
    .where(
      and(
        eq(projectMembers.projectId, projectId),
        eq(users.id, userId),
        eq(users.status, 'active'),
      ),
    );
  return row ?? null;
}

/**
 * Paused unless TICKET_EMAILS_ENABLED=true on the api (a developer setting, off by default). Bells are not affected.
 * Queues one email per person, after the ticket's transaction. A queue failure is reported: the ticket is saved.
 */
export async function emailTicket(
  template: 'ticket_new' | 'ticket_resolved',
  ticket: TicketRow,
  people: Person[],
): Promise<void> {
  if (!getApiEnv().TICKET_EMAILS_ENABLED) return;
  const change = ticket.statusChangedAt ?? ticket.createdAt;
  for (const p of people) {
    try {
      await enqueue(
        'email.send',
        {
          to: p.email,
          template,
          locale: p.locale,
          data: {
            projectName: ticket.projectName,
            link: appLink(
              getApiEnv().APP_URL,
              p.locale,
              `/p/${ticket.projectId}/support?ticket=${ticket.id}`,
            ),
          },
        },
        { singletonKey: `ticket:${ticket.id}:${template}:${change}:${p.id}` },
      );
    } catch (err) {
      await reportError({
        source: 'api',
        fingerprint: 'tickets:email',
        message: `could not queue a ticket email (${err instanceof Error ? err.name : 'error'})`,
        context: { ticketId: ticket.id, projectId: ticket.projectId },
      });
    }
  }
}
