import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { z } from 'zod';
import { clientNotificationKinds, type notificationKind } from '../../contracts/common.ts';
import type {
  MarkNotificationsReadResponse,
  NotificationsResponse,
} from '../../contracts/notifications.ts';

type NotificationKind = z.infer<typeof notificationKind>;

import { AppError } from '../../lib/errors/index.ts';
import type { ResolvedSession } from '../../lib/http/route.ts';
import { emitChange, withSystem, withTenant } from '../../lib/tenant/index.ts';
import { audit } from '../audit/index.ts';
import { actorOf } from '../auth/actor.ts';
import { contacts } from '../contacts/schema.ts';
import { leadEffectiveSource } from '../leads/index.ts';
import { leads } from '../leads/schema.ts';
import { projects } from '../projects/schema.ts';
import { notifications } from './schema.ts';

// A client hears about connections, new leads and messages, and its own leads and tasks (`clientNotificationKinds`).
// Staff see every kind.
// The filter is in the query: a manager must not read a colleague's rows either (user_id = the caller).

const TITLES: Record<NotificationKind, string> = {
  new_lead: 'New lead',
  new_message: 'New message',
  no_reply: 'No reply yet',
  task_due: 'Task reminder',
  connection_issue: 'Connection needs attention',
  client_marked: 'A client marked a lead',
  rule: 'Automation rule',
  ticket_new: 'New support ticket',
  ticket_status: 'Your support ticket was updated',
};

function assertProject(session: ResolvedSession, projectId: string | undefined): void {
  if (!projectId || session.role !== 'client') return;
  if (!session.projectIds.includes(projectId)) throw new AppError('NOT_FOUND');
}

export async function listNotifications(
  session: ResolvedSession,
  projectId?: string,
): Promise<NotificationsResponse> {
  assertProject(session, projectId);
  return withTenant(session, async (tx) => {
    const mine = eq(notifications.userId, session.userId);
    const scope = projectId ? eq(notifications.projectId, projectId) : undefined;
    const kinds =
      session.role === 'client'
        ? inArray(notifications.kind, [...clientNotificationKinds])
        : undefined;
    const where = and(mine, scope, kinds);

    const [countRow] = await tx
      .select({ n: sql<number>`count(*)::int`.mapWith(Number) })
      .from(notifications)
      .where(and(where, isNull(notifications.readAt)));
    const rows = await tx
      .select({
        id: notifications.id,
        projectId: notifications.projectId,
        projectName: projects.name,
        kind: notifications.kind,
        refId: notifications.refId,
        readAt: notifications.readAt,
        createdAt: notifications.createdAt,
      })
      .from(notifications)
      .innerJoin(projects, eq(projects.id, notifications.projectId))
      .where(where)
      .orderBy(desc(notifications.createdAt))
      .limit(30);

    const leadIds = rows.flatMap((r) => (r.kind === 'new_lead' && r.refId ? [r.refId] : []));
    const leadRows =
      leadIds.length === 0
        ? []
        : await tx
            .select({ id: leads.id, source: leadEffectiveSource(), name: contacts.name })
            .from(leads)
            .innerJoin(contacts, eq(contacts.id, leads.contactId))
            .where(inArray(leads.id, leadIds));
    const leadsById = new Map(leadRows.map((r) => [r.id, r]));

    return {
      unread: countRow?.n ?? 0,
      items: rows.map((r) => {
        const lead = r.refId ? leadsById.get(r.refId) : undefined;
        let title = TITLES[r.kind] ?? 'Update';
        if (r.kind === 'new_lead' && lead?.name) title = `New lead: ${lead.name} (${lead.source})`;
        else if (r.kind === 'new_lead' && lead) title = `New lead (${lead.source})`;
        return {
          id: r.id,
          projectId: r.projectId,
          projectName: r.projectName,
          kind: r.kind,
          refId: r.refId,
          read: r.readAt !== null,
          createdAt: r.createdAt.toISOString(),
          title,
        };
      }),
    };
  });
}

export async function markNotificationsRead(
  session: ResolvedSession,
  projectId?: string,
): Promise<MarkNotificationsReadResponse> {
  assertProject(session, projectId);
  const result = await withTenant(session, async (tx) => {
    const kinds =
      session.role === 'client'
        ? inArray(notifications.kind, [...clientNotificationKinds])
        : undefined;
    const updated = await tx
      .update(notifications)
      .set({ readAt: new Date() })
      .where(
        and(
          eq(notifications.userId, session.userId),
          isNull(notifications.readAt),
          projectId ? eq(notifications.projectId, projectId) : undefined,
          kinds,
        ),
      )
      .returning({ id: notifications.id, projectId: notifications.projectId });
    await audit(tx, {
      actor: actorOf(session),
      action: 'notification.read',
      projectId: projectId ?? null,
      entity: 'notification',
      meta: { count: updated.length },
    });
    const projects: string[] = [];
    const seen = new Set<string>();
    for (const row of updated) {
      if (seen.has(row.projectId)) continue;
      seen.add(row.projectId);
      projects.push(row.projectId);
    }
    return { marked: updated.length, projects };
  });
  // change_feed is staff-or-system write. A client still wakes their other tabs, so the feed row is written
  // as the system for that project after the mark commits.
  for (const id of result.projects) {
    await withSystem(id, (tx) => emitChange(tx, 'notification', id, session.userId));
  }
  return { marked: result.marked };
}
