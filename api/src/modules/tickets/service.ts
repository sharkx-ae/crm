import { and, desc, eq, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type {
  CreateTicketRequest,
  SetTicketStatusRequest,
  TicketDetail,
  TicketRow,
  TicketsPage,
  TicketsQuery,
} from '../../contracts/tickets.ts';
import { TICKET_SUBJECT_MIN } from '../../contracts/tickets.ts';
import { AppError, reportError } from '../../lib/errors/index.ts';
import type { ResolvedSession } from '../../lib/http/route.ts';
import { hit, rateKey, rules } from '../../lib/rate-limit/index.ts';
import { emitChange, type Tx, withTenant } from '../../lib/tenant/index.ts';
import { audit } from '../audit/index.ts';
import { actorOf } from '../auth/actor.ts';
import { users } from '../auth/schema.ts';
import { assertCan, sanitizeNoteText, withProject } from '../leads/index.ts';
import { notifyTx } from '../notifications/service.ts';
import { projects } from '../projects/schema.ts';
import { activeMember, activeStaff, emailTicket, type Person } from './notify.ts';
import { supportTickets } from './schema.ts';

// Support tickets (R19). A client user raises one and reads its project's; staff read every project's and change the
// status. The subject and the message never reach a log, an audit row, a bell or an email.

const author = alias(users, 'ticket_author');
const changer = alias(users, 'ticket_changer');

const columns = {
  id: supportTickets.id,
  projectId: supportTickets.projectId,
  projectName: projects.name,
  subject: supportTickets.subject,
  status: supportTickets.status,
  createdByName: author.name,
  createdAt: supportTickets.createdAt,
  statusChangedAt: supportTickets.statusChangedAt,
};

type RowRecord = Omit<TicketRow, 'createdAt' | 'statusChangedAt'> & {
  createdAt: Date;
  statusChangedAt: Date | null;
};

/** Named fields only: the client view is strict, so nothing extra may slip in. */
const toRow = (r: RowRecord): TicketRow => ({
  id: r.id,
  projectId: r.projectId,
  projectName: r.projectName,
  subject: r.subject,
  status: r.status,
  createdByName: r.createdByName,
  createdAt: r.createdAt.toISOString(),
  statusChangedAt: r.statusChangedAt?.toISOString() ?? null,
});

/** One client project's tickets, or every project's for staff when the query names none. Newest first. */
export async function listTickets(session: ResolvedSession, q: TicketsQuery): Promise<TicketsPage> {
  const read = async (tx: Tx): Promise<TicketsPage> => {
    const scope = q.projectId ? eq(supportTickets.projectId, q.projectId) : undefined;
    const counted = await tx
      .select({
        status: supportTickets.status,
        n: sql<number>`count(*)::int`.mapWith(Number),
      })
      .from(supportTickets)
      .where(scope)
      .groupBy(supportTickets.status);
    const counts = { open: 0, in_progress: 0, resolved: 0 };
    for (const c of counted) counts[c.status] = c.n;

    const rows = await tx
      .select(columns)
      .from(supportTickets)
      .innerJoin(projects, eq(projects.id, supportTickets.projectId))
      .leftJoin(author, eq(author.id, supportTickets.createdBy))
      .where(and(scope, q.status ? eq(supportTickets.status, q.status) : undefined))
      .orderBy(desc(supportTickets.createdAt), desc(supportTickets.id))
      .limit(q.limit)
      .offset((q.page - 1) * q.limit);
    return {
      rows: rows.map(toRow),
      total: q.status ? counts[q.status] : counts.open + counts.in_progress + counts.resolved,
      counts,
    };
  };
  if (q.projectId) {
    assertCan(session, 'ticket.read', q.projectId);
    return withProject(session, q.projectId, read);
  }
  if (session.role === 'client') throw new AppError('FORBIDDEN');
  return withTenant(session, read);
}

async function load(
  tx: Tx,
  session: ResolvedSession,
  projectId: string,
  id: string,
): Promise<TicketDetail> {
  const [row] = await tx
    .select({ ...columns, message: supportTickets.message, changedByName: changer.name })
    .from(supportTickets)
    .innerJoin(projects, eq(projects.id, supportTickets.projectId))
    .leftJoin(author, eq(author.id, supportTickets.createdBy))
    .leftJoin(changer, eq(changer.id, supportTickets.statusChangedBy))
    .where(and(eq(supportTickets.id, id), eq(supportTickets.projectId, projectId)));
  if (!row) throw new AppError('NOT_FOUND');
  const base = { ticket: toRow(row), message: row.message };
  return session.role === 'client'
    ? { view: 'client', ...base }
    : { view: 'staff', ...base, statusChangedByName: row.changedByName };
}

export async function getTicket(
  session: ResolvedSession,
  id: string,
  projectId: string,
): Promise<TicketDetail> {
  assertCan(session, 'ticket.read', projectId);
  return withProject(session, projectId, (tx) => load(tx, session, projectId, id));
}

/** In the ticket's own transaction: a save that fails gives the count back. A limiter fault never blocks a ticket. */
async function chargeTicket(tx: Tx, userId: string): Promise<void> {
  try {
    const result = await tx.transaction((savepoint) =>
      hit(savepoint, rateKey('ticket-create', userId), rules.ticketCreate),
    );
    if (!result.allowed)
      throw new AppError('RATE_LIMITED', { retryAfterSec: result.retryAfterSec });
  } catch (e) {
    if (e instanceof AppError) throw e;
    await reportError({ source: 'api', fingerprint: 'tickets:limiter', message: 'limiter' });
  }
}

const invalid = (path: string, code: string) =>
  new AppError('VALIDATION', { details: { issues: [{ path, code }] } });

/** Raises a ticket. The same `clientRequestId` again returns the first ticket: no new row, audit, bell or email. */
export async function createTicket(
  session: ResolvedSession,
  input: CreateTicketRequest,
): Promise<TicketDetail> {
  const { projectId, clientRequestId } = input;
  assertCan(session, 'ticket.create', projectId);
  // The contract checked the lengths; removing control characters can leave less than it allows.
  const subject = sanitizeNoteText(input.subject).replace(/\s+/g, ' ').trim();
  if (subject.length < TICKET_SUBJECT_MIN) throw invalid('subject', 'too_small');
  const message = sanitizeNoteText(input.message.replace(/\r\n?/g, '\n')).trim();
  if (!message) throw invalid('message', 'too_small');

  const sameRequest = and(
    eq(supportTickets.projectId, projectId),
    eq(supportTickets.createdBy, session.userId),
    eq(supportTickets.clientRequestId, clientRequestId),
  );
  const result = await withProject(session, projectId, async (tx) => {
    const [row] = await tx
      .insert(supportTickets)
      .values({ projectId, createdBy: session.userId, clientRequestId, subject, message })
      .onConflictDoNothing()
      .returning({ id: supportTickets.id });
    if (!row) {
      // A repeat, also one sent at the same moment (the insert waited for it). It does not use up the person's limit.
      const [first] = await tx
        .select({ id: supportTickets.id })
        .from(supportTickets)
        .where(sameRequest);
      if (!first) throw new AppError('INTERNAL');
      return { detail: await load(tx, session, projectId, first.id), staff: [] as Person[] };
    }
    await chargeTicket(tx, session.userId);
    await audit(tx, {
      actor: actorOf(session),
      action: 'ticket.created',
      projectId,
      entity: 'ticket',
      entityId: row.id,
    });
    const staff = await activeStaff(tx);
    await notifyTx(tx, {
      projectId,
      roles: ['manager', 'super_admin'],
      kind: 'ticket_new',
      refId: row.id,
    });
    return { detail: await load(tx, session, projectId, row.id), staff };
  });
  await emailTicket('ticket_new', result.detail.ticket, result.staff);
  return result.detail;
}

/** Staff only. The status it already has changes nothing and tells nobody. */
export async function setTicketStatus(
  session: ResolvedSession,
  id: string,
  { projectId, status }: SetTicketStatusRequest,
): Promise<TicketDetail> {
  assertCan(session, 'ticket.manage', projectId);
  const result = await withProject(session, projectId, async (tx) => {
    const [current] = await tx
      .select({ status: supportTickets.status, createdBy: supportTickets.createdBy })
      .from(supportTickets)
      .where(and(eq(supportTickets.id, id), eq(supportTickets.projectId, projectId)))
      .for('update');
    if (!current) throw new AppError('NOT_FOUND');
    if (current.status === status) {
      return { detail: await load(tx, session, projectId, id), person: null };
    }
    await tx
      .update(supportTickets)
      .set({ status, statusChangedAt: new Date(), statusChangedBy: session.userId })
      .where(eq(supportTickets.id, id));
    await audit(tx, {
      actor: actorOf(session),
      action: 'ticket.status_changed',
      projectId,
      entity: 'ticket',
      entityId: id,
      meta: { from: current.status, to: status },
    });
    // Only someone who can still open the ticket hears about it. With nobody to tell, open screens still refresh.
    const person = current.createdBy ? await activeMember(tx, projectId, current.createdBy) : null;
    if (person) {
      await notifyTx(tx, { projectId, userIds: [person.id], kind: 'ticket_status', refId: id });
    } else {
      await emitChange(tx, 'notification', projectId, id);
    }
    return { detail: await load(tx, session, projectId, id), person };
  });
  if (result.person && status === 'resolved') {
    await emailTicket('ticket_resolved', result.detail.ticket, [result.person]);
  }
  return result.detail;
}
