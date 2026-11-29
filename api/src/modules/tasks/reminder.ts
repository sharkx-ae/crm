import { and, eq, gte, inArray } from 'drizzle-orm';
import { getWorkerEnv } from '../../lib/env.ts';
import { reportError } from '../../lib/errors/index.ts';
import { appLink } from '../../lib/links.ts';
import { enqueue, getBoss } from '../../lib/queue/index.ts';
import { withSystem } from '../../lib/tenant/index.ts';
import { users } from '../auth/schema.ts';
import { notifications } from '../notifications/schema.ts';
import { notifyTx } from '../notifications/service.ts';
import { tasks } from './schema.ts';

// `task.reminder` (CONTRACTS §5): one delayed job per task, due at `due_at`. A job is never trusted to still be
// wanted: when it runs it re-reads the task, so an edited due date, a done task or a lost assignee make a stale job a
// no-op even if cancelling it failed. Nothing here logs or alerts with a task title.

const STAFF = ['manager', 'super_admin'] as const;

/** Queues the reminder for `dueAt`. Runs after the task's transaction commits; a queue failure is alerted, not thrown. */
export async function scheduleReminder(
  projectId: string,
  taskId: string,
  dueAt: Date,
): Promise<void> {
  try {
    await enqueue(
      'task.reminder',
      { taskId, projectId },
      { startAfter: dueAt, singletonKey: `task-reminder:${taskId}:${dueAt.getTime()}` },
    );
  } catch (err) {
    await reportError({
      source: 'api',
      fingerprint: 'tasks:schedule-reminder',
      message: `could not queue a task reminder (${err instanceof Error ? err.name : 'error'})`,
      context: { taskId, projectId },
    });
  }
}

/** Cancels the reminders still waiting for this task. Best effort: the handler re-checks the task anyway. */
export async function cancelReminders(taskId: string): Promise<void> {
  try {
    const boss = await getBoss();
    const waiting = await boss.findJobs('task.reminder', { data: { taskId }, queued: true });
    if (waiting.length) {
      await boss.cancel(
        'task.reminder',
        waiting.map((j) => j.id),
      );
    }
  } catch {
    // the stale job will find a done or moved task and do nothing
  }
}

export type ReminderOutcome =
  | 'sent'
  | 'already_sent'
  | 'missing'
  | 'done'
  | 'not_due'
  | 'unassigned';

type Deps = {
  now?: Date;
  appUrl?: string;
  /** Queues the email copy; tests replace it. */
  sendEmail?: typeof enqueue;
};

/**
 * Runs when the reminder job fires. The bell row is written in one transaction after a check that it was not
 * already written for this due time (a retry after a crash finds it). The email is queued with a key made from the
 * task, the due time and the assignee, so a retry cannot queue it twice either.
 */
export async function processReminder(
  data: { taskId: string; projectId: string },
  deps: Deps = {},
): Promise<ReminderOutcome> {
  const now = deps.now ?? new Date();
  const send = deps.sendEmail ?? enqueue;

  const result = await withSystem(data.projectId, async (tx) => {
    const [task] = await tx
      .select({
        title: tasks.title,
        dueAt: tasks.dueAt,
        doneAt: tasks.doneAt,
        assigneeId: tasks.assigneeId,
      })
      .from(tasks)
      .where(and(eq(tasks.id, data.taskId), eq(tasks.projectId, data.projectId)));
    if (!task) return { outcome: 'missing' as const };
    if (task.doneAt) return { outcome: 'done' as const };
    // A job from before the due date was moved: the new date has its own job.
    if (!task.dueAt || task.dueAt > now) return { outcome: 'not_due' as const };
    if (!task.assigneeId) return { outcome: 'unassigned' as const };

    const [assignee] = await tx
      .select({ id: users.id, email: users.email, locale: users.locale })
      .from(users)
      .where(
        and(
          eq(users.id, task.assigneeId),
          eq(users.status, 'active'),
          inArray(users.role, [...STAFF]),
        ),
      );
    if (!assignee) return { outcome: 'unassigned' as const };

    const [already] = await tx
      .select({ id: notifications.id })
      .from(notifications)
      .where(
        and(
          eq(notifications.projectId, data.projectId),
          eq(notifications.userId, assignee.id),
          eq(notifications.kind, 'task_due'),
          eq(notifications.refId, data.taskId),
          gte(notifications.createdAt, task.dueAt),
        ),
      );
    if (!already) {
      await notifyTx(tx, {
        projectId: data.projectId,
        userIds: [assignee.id],
        kind: 'task_due',
        refId: data.taskId,
        email: true,
      });
    }
    return {
      outcome: already ? ('already_sent' as const) : ('sent' as const),
      title: task.title,
      dueAt: task.dueAt,
      assignee,
    };
  });

  if (!('assignee' in result) || !result.assignee) return result.outcome;

  const appUrl = deps.appUrl ?? getWorkerEnv().APP_URL;
  if (!appUrl) throw new Error('APP_URL is not set on the worker: reminder emails need it');
  await send(
    'email.send',
    {
      to: result.assignee.email,
      template: 'task_due',
      locale: result.assignee.locale,
      data: {
        title: result.title,
        link: appLink(appUrl, result.assignee.locale, `/p/${data.projectId}/tasks`),
      },
    },
    {
      singletonKey: `task-due-email:${data.taskId}:${result.dueAt.getTime()}:${result.assignee.id}`,
      singletonSeconds: 86_400,
    },
  );
  return result.outcome;
}
