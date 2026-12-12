import { and, asc, desc, eq, inArray, isNull, lt, sql } from 'drizzle-orm';
import type {
  AssigneeChoice,
  CreateTaskRequest,
  Task,
  TasksQuery,
  TasksResponse,
  UpdateTaskRequest,
} from '../../contracts/tasks.ts';
import { AppError } from '../../lib/errors/index.ts';
import type { ResolvedSession } from '../../lib/http/route.ts';
import { emitChange, type Tx, withTenant } from '../../lib/tenant/index.ts';
import { audit } from '../audit/index.ts';
import { actorOf } from '../auth/actor.ts';
import { users } from '../auth/schema.ts';
import { nextOpening } from '../automation/hours.ts';
import { contacts } from '../contacts/schema.ts';
import { assertCan, peekNextManager } from '../leads/index.ts';
import { leads } from '../leads/schema.ts';
import { toDailyHours } from '../projects/hours.ts';
import { projects } from '../projects/schema.ts';
import { cancelReminders, scheduleReminder } from './reminder.ts';
import { tasks } from './schema.ts';
import { localToUtc, utcToLocal } from './time.ts';

// Tasks (F8b). SHARKX staff only (`task.manage`; the table has client_access none). Staff see every client, so "the
// client's team" is every active manager plus the super admin. An assignee who is disabled (or no longer staff) is
// shown as unassigned; the row keeps the id so a re-enabled manager gets it back.

const LIST_CAP = 500;
const STAFF_ROLES = ['manager', 'super_admin'] as const;

/** Active managers and the super admin: who a task can be given to. */
export async function assigneeChoices(tx: Tx): Promise<AssigneeChoice[]> {
  return tx
    .select({ id: users.id, name: users.name })
    .from(users)
    .where(and(inArray(users.role, [...STAFF_ROLES]), eq(users.status, 'active')))
    .orderBy(asc(users.name), asc(users.id));
}

async function timezoneOf(tx: Tx, projectId: string): Promise<string> {
  const [row] = await tx
    .select({ timezone: projects.timezone })
    .from(projects)
    .where(eq(projects.id, projectId));
  if (!row) throw new AppError('NOT_FOUND');
  return row.timezone;
}

const columns = {
  id: tasks.id,
  projectId: tasks.projectId,
  leadId: tasks.leadId,
  leadName: contacts.name,
  title: tasks.title,
  dueAt: tasks.dueAt,
  doneAt: tasks.doneAt,
  assigneeId: tasks.assigneeId,
  assigneeName: users.name,
  assigneeStatus: users.status,
  assigneeRole: users.role,
  createdAt: tasks.createdAt,
};

type TaskRecord = {
  id: string;
  projectId: string;
  leadId: string | null;
  leadName: string | null;
  title: string;
  dueAt: Date | null;
  doneAt: Date | null;
  assigneeId: string | null;
  assigneeName: string | null;
  assigneeStatus: string | null;
  assigneeRole: string | null;
  createdAt: Date;
};

function toTask(r: TaskRecord, timezone: string, now: Date): Task {
  const hasAccess =
    r.assigneeId !== null &&
    r.assigneeStatus === 'active' &&
    (STAFF_ROLES as readonly string[]).includes(r.assigneeRole ?? '');
  return {
    id: r.id,
    projectId: r.projectId,
    leadId: r.leadId,
    leadName: r.leadName,
    title: r.title,
    dueAt: r.dueAt?.toISOString() ?? null,
    due: r.dueAt ? utcToLocal(r.dueAt, timezone) : null,
    doneAt: r.doneAt?.toISOString() ?? null,
    assigneeId: hasAccess ? r.assigneeId : null,
    assigneeName: hasAccess ? r.assigneeName : null,
    overdue: r.doneAt === null && r.dueAt !== null && r.dueAt < now,
    createdAt: r.createdAt.toISOString(),
  };
}

function base(tx: Tx) {
  return tx
    .select(columns)
    .from(tasks)
    .leftJoin(users, eq(users.id, tasks.assigneeId))
    .leftJoin(leads, eq(leads.id, tasks.leadId))
    .leftJoin(contacts, eq(contacts.id, leads.contactId));
}

/** A task of a test lead is never shown (test leads are hidden everywhere). */
const notTest = sql`coalesce(${leads.isTest}, false) = false`;

/** One lead's tasks: open first, newest created first (a task just added is on top). Used by the lead drawer (staff). */
export async function leadTasks(
  tx: Tx,
  projectId: string,
  leadId: string,
  now: Date = new Date(),
): Promise<Task[]> {
  const timezone = await timezoneOf(tx, projectId);
  const rows = await base(tx)
    .where(and(eq(tasks.projectId, projectId), eq(tasks.leadId, leadId)))
    .orderBy(sql`${tasks.doneAt} is not null`, desc(tasks.createdAt), desc(tasks.id))
    .limit(LIST_CAP);
  return rows.map((r) => toTask(r, timezone, now));
}

export async function listTasks(
  session: ResolvedSession,
  q: TasksQuery,
  now: Date = new Date(),
): Promise<TasksResponse> {
  assertCan(session, 'task.manage', q.projectId);
  return withTenant(session, async (tx) => {
    const timezone = await timezoneOf(tx, q.projectId);
    const status =
      q.status === 'open'
        ? isNull(tasks.doneAt)
        : q.status === 'done'
          ? sql`${tasks.doneAt} is not null`
          : undefined;
    const rows = await base(tx)
      .where(
        and(
          eq(tasks.projectId, q.projectId),
          q.leadId ? eq(tasks.leadId, q.leadId) : undefined,
          status,
          notTest,
        ),
      )
      // Done: the latest finished first. Open (and all): the newest task first, so one just created is on top; a column
      // header sorts it by anything else (due date included) in the browser.
      .orderBy(
        q.status === 'done' ? desc(tasks.doneAt) : desc(tasks.createdAt),
        q.status === 'done' ? asc(tasks.id) : desc(tasks.id),
      )
      .limit(LIST_CAP);
    return {
      tasks: rows.map((r) => toTask(r, timezone, now)),
      assignees: await assigneeChoices(tx),
      timezone,
    };
  });
}

async function requireAssignee(tx: Tx, id: string): Promise<void> {
  const ok = (await assigneeChoices(tx)).some((a) => a.id === id);
  if (!ok) throw new AppError('VALIDATION', { details: { reason: 'assignee' } });
}

async function load(tx: Tx, projectId: string, id: string): Promise<Task> {
  const timezone = await timezoneOf(tx, projectId);
  const [row] = await base(tx).where(and(eq(tasks.id, id), eq(tasks.projectId, projectId)));
  if (!row) throw new AppError('NOT_FOUND');
  return toTask(row, timezone, new Date());
}

export async function createTask(
  session: ResolvedSession,
  projectId: string,
  input: CreateTaskRequest,
): Promise<Task> {
  assertCan(session, 'task.manage', projectId);
  const created = await withTenant(session, async (tx) => {
    const timezone = await timezoneOf(tx, projectId);
    if (input.leadId) {
      const [lead] = await tx
        .select({ id: leads.id })
        .from(leads)
        .where(
          and(eq(leads.id, input.leadId), eq(leads.projectId, projectId), eq(leads.isTest, false)),
        );
      if (!lead) throw new AppError('NOT_FOUND');
    }
    await requireAssignee(tx, input.assigneeId);
    const dueAt = localToUtc(input.due, timezone);
    const [row] = await tx
      .insert(tasks)
      .values({
        projectId,
        leadId: input.leadId ?? null,
        assigneeId: input.assigneeId,
        title: input.title,
        dueAt,
      })
      .returning({ id: tasks.id });
    if (!row) throw new AppError('INTERNAL');
    await audit(tx, {
      actor: actorOf(session),
      action: 'task.created',
      projectId,
      entity: 'task',
      entityId: row.id,
      meta: { leadId: input.leadId ?? null, dueAt: dueAt.toISOString() },
    });
    await emitChange(tx, 'task', projectId, row.id);
    return { id: row.id, dueAt };
  });
  await scheduleReminder(projectId, created.id, created.dueAt);
  return withTenant(session, (tx) => load(tx, projectId, created.id));
}

/**
 * Rule action "create task". Assignee is the active owner, otherwise the next active manager
 * without moving the round-robin cursor. Due is the next open instant. System actor.
 * The caller schedules the reminder after this transaction commits. Does not call the rules engine.
 */
export async function createTaskTx(
  tx: Tx,
  input: { projectId: string; leadId: string; title: string; now: Date; fromRule: true },
): Promise<{ id: string; dueAt: Date } | null> {
  const [lead] = await tx
    .select({ ownerId: leads.ownerId })
    .from(leads)
    .where(
      and(
        eq(leads.id, input.leadId),
        eq(leads.projectId, input.projectId),
        eq(leads.isTest, false),
      ),
    );
  if (!lead) return null;

  const owner = lead.ownerId
    ? (
        await tx
          .select({ id: users.id })
          .from(users)
          .where(
            and(eq(users.id, lead.ownerId), eq(users.role, 'manager'), eq(users.status, 'active')),
          )
      )[0]
    : undefined;
  const assigneeId = owner?.id ?? (await peekNextManager(tx, input.projectId));
  if (!assigneeId) return null;

  const [project] = await tx
    .select({ timezone: projects.timezone, businessHours: projects.businessHours })
    .from(projects)
    .where(eq(projects.id, input.projectId));
  if (!project) return null;
  const dueAt = nextOpening(input.now, toDailyHours(project.businessHours), project.timezone);

  const [row] = await tx
    .insert(tasks)
    .values({
      projectId: input.projectId,
      leadId: input.leadId,
      assigneeId,
      title: input.title,
      dueAt,
    })
    .returning({ id: tasks.id });
  if (!row) throw new AppError('INTERNAL');
  await audit(tx, {
    actor: { kind: 'system' },
    action: 'task.created',
    projectId: input.projectId,
    entity: 'task',
    entityId: row.id,
    meta: { leadId: input.leadId, dueAt: dueAt.toISOString() },
  });
  await emitChange(tx, 'task', input.projectId, row.id);
  return { id: row.id, dueAt };
}

export async function updateTask(
  session: ResolvedSession,
  projectId: string,
  id: string,
  input: UpdateTaskRequest,
): Promise<Task> {
  assertCan(session, 'task.manage', projectId);
  const moved = await withTenant(session, async (tx) => {
    const timezone = await timezoneOf(tx, projectId);
    const [current] = await tx
      .select({ doneAt: tasks.doneAt, dueAt: tasks.dueAt })
      .from(tasks)
      .where(and(eq(tasks.id, id), eq(tasks.projectId, projectId)))
      .for('update');
    if (!current) throw new AppError('NOT_FOUND');
    if (current.doneAt) throw new AppError('CONFLICT', { details: { reason: 'done' } });

    const patch: Partial<typeof tasks.$inferInsert> = {};
    if (input.title !== undefined) patch.title = input.title;
    if (input.assigneeId !== undefined) {
      await requireAssignee(tx, input.assigneeId);
      patch.assigneeId = input.assigneeId;
    }
    const dueAt = input.due ? localToUtc(input.due, timezone) : null;
    if (dueAt) patch.dueAt = dueAt;
    await tx.update(tasks).set(patch).where(eq(tasks.id, id));
    await audit(tx, {
      actor: actorOf(session),
      action: 'task.updated',
      projectId,
      entity: 'task',
      entityId: id,
      meta: { fields: Object.keys(patch) },
    });
    await emitChange(tx, 'task', projectId, id);
    return dueAt && dueAt.getTime() !== current.dueAt?.getTime() ? dueAt : null;
  });
  if (moved) {
    await cancelReminders(id);
    await scheduleReminder(projectId, id, moved);
  }
  return withTenant(session, (tx) => load(tx, projectId, id));
}

/** Marks a task done. Done twice is a no-op that still leaves one audit row (`changed: false`). */
export async function completeTask(
  session: ResolvedSession,
  projectId: string,
  id: string,
): Promise<Task> {
  assertCan(session, 'task.manage', projectId);
  const changed = await withTenant(session, async (tx) => {
    const [current] = await tx
      .select({ doneAt: tasks.doneAt })
      .from(tasks)
      .where(and(eq(tasks.id, id), eq(tasks.projectId, projectId)))
      .for('update');
    if (!current) throw new AppError('NOT_FOUND');
    const changed = current.doneAt === null;
    if (changed) {
      await tx.update(tasks).set({ doneAt: new Date() }).where(eq(tasks.id, id));
      await emitChange(tx, 'task', projectId, id);
    }
    await audit(tx, {
      actor: actorOf(session),
      action: 'task.completed',
      projectId,
      entity: 'task',
      entityId: id,
      meta: { changed },
    });
    return changed;
  });
  if (changed) await cancelReminders(id);
  return withTenant(session, (tx) => load(tx, projectId, id));
}

/**
 * Overdue open tasks per client at `now` (for the agency view, F13a): open, due before `now`, not on a test lead.
 * Overdue is an instant, so the client's time zone matters where the due time is typed (createTask), not here.
 */
export async function overdueCounts(tx: Tx, now: Date = new Date()): Promise<Map<string, number>> {
  const rows = await tx
    .select({ projectId: tasks.projectId, n: sql<number>`count(*)::int`.mapWith(Number) })
    .from(tasks)
    .leftJoin(leads, eq(leads.id, tasks.leadId))
    .where(and(isNull(tasks.doneAt), lt(tasks.dueAt, now), notTest))
    .groupBy(tasks.projectId);
  return new Map(rows.map((r) => [r.projectId, r.n]));
}
