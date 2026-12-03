import { and, eq, gt, gte, ne } from 'drizzle-orm';
import { type JobPayload, jobs } from '../../contracts/jobs.ts';
import { getWorkerEnv } from '../../lib/env.ts';
import { reportError } from '../../lib/errors/index.ts';
import { appLink } from '../../lib/links.ts';
import { enqueue, getBoss } from '../../lib/queue/index.ts';
import { type Tx, withSystem } from '../../lib/tenant/index.ts';
import { users } from '../auth/schema.ts';
import { leads } from '../leads/schema.ts';
import { notifyTx } from '../notifications/index.ts';
import { notifications } from '../notifications/schema.ts';
import { toDailyHours } from '../projects/hours.ts';
import { projects } from '../projects/schema.ts';
import { waConversations, waMessages } from '../whatsapp/schema.ts';
import { nextFireAt } from './hours.ts';

// Built-in no-reply alert (F12). The job stores an absolute instant. Saving hours later does not move it.
// The handler re-reads the lead, the messages and the hours, so a missed cancel sends nothing.
// A timer firing writes no audit row.

type Send = typeof enqueue;

type TimerJob = { id: string; data?: { kind?: string } };

type TimerQueue = {
  findJobs: (
    name: 'automation.timer',
    opts: { data: { leadId: string }; queued: true },
  ) => Promise<TimerJob[]>;
  cancel: (name: 'automation.timer', ids: string[]) => Promise<unknown>;
};

export type TimerDeps = {
  now?: Date;
  appUrl?: string;
  send?: Send;
  queue?: TimerQueue;
};

const timerKey = (leadId: string, since: string) => `no-reply:${leadId}:${since}`;
const emailKey = (leadId: string, since: string, userId: string) =>
  `no-reply-email:${leadId}:${since}:${userId}`;

async function repliedAfter(tx: Tx, projectId: string, contactId: string, since: Date) {
  const [row] = await tx
    .select({ id: waMessages.id })
    .from(waMessages)
    .innerJoin(waConversations, eq(waConversations.id, waMessages.conversationId))
    .where(
      and(
        eq(waConversations.projectId, projectId),
        eq(waConversations.contactId, contactId),
        eq(waMessages.direction, 'out'),
        ne(waMessages.origin, 'history'),
        gt(waMessages.ts, since),
      ),
    )
    .limit(1);
  return Boolean(row);
}

async function newerInbound(tx: Tx, projectId: string, contactId: string, since: Date) {
  const [row] = await tx
    .select({ id: waMessages.id })
    .from(waMessages)
    .innerJoin(waConversations, eq(waConversations.id, waMessages.conversationId))
    .where(
      and(
        eq(waConversations.projectId, projectId),
        eq(waConversations.contactId, contactId),
        eq(waMessages.direction, 'in'),
        eq(waMessages.origin, 'customer'),
        gt(waMessages.ts, since),
      ),
    )
    .limit(1);
  return Boolean(row);
}

/** Queues the built-in alert for one inbound. A test lead queues nothing. Returns the instant, or null. */
export async function scheduleNoReply(
  input: { projectId: string; leadId: string; since: Date },
  deps: TimerDeps = {},
): Promise<Date | null> {
  const send = deps.send ?? enqueue;
  const since = input.since.toISOString();
  try {
    const startAfter = await withSystem(input.projectId, async (tx) => {
      const [lead] = await tx
        .select({ isTest: leads.isTest })
        .from(leads)
        .where(and(eq(leads.id, input.leadId), eq(leads.projectId, input.projectId)));
      if (!lead || lead.isTest) return null;
      const [project] = await tx
        .select({
          timezone: projects.timezone,
          businessHours: projects.businessHours,
          firstReplyMinutes: projects.firstReplyMinutes,
        })
        .from(projects)
        .where(eq(projects.id, input.projectId));
      if (!project) return null;
      return nextFireAt(
        input.since,
        project.firstReplyMinutes,
        toDailyHours(project.businessHours),
        project.timezone,
      );
    });
    if (!startAfter) return null;
    await send(
      'automation.timer',
      { projectId: input.projectId, leadId: input.leadId, since, kind: 'no_reply' },
      { startAfter, singletonKey: timerKey(input.leadId, since) },
    );
    return startAfter;
  } catch (err) {
    await reportError({
      source: 'api',
      fingerprint: 'automation:schedule-no-reply',
      message: `could not queue a no-reply alert (${err instanceof Error ? err.name : 'error'})`,
      context: { projectId: input.projectId, leadId: input.leadId },
    });
    return null;
  }
}

/**
 * After a stored message commits. A live inbound arms the built-in alert. A live outbound drops it.
 * History never starts a timer. A test lead is ignored inside `scheduleNoReply`.
 */
export async function onLiveMessage(
  input: {
    projectId: string;
    leadId: string;
    direction: 'in' | 'out';
    origin: 'customer' | 'app' | 'history';
    ts: Date;
  },
  deps: TimerDeps = {},
): Promise<void> {
  if (input.origin === 'history') return;
  if (input.direction === 'in') {
    await scheduleNoReply(
      { projectId: input.projectId, leadId: input.leadId, since: input.ts },
      deps,
    );
    return;
  }
  await cancelNoReply(input.leadId, deps);
}

/** Drops a waiting no-reply job. Best effort: the handler sends nothing if a reply already won. */
export async function cancelNoReply(leadId: string, deps: TimerDeps = {}): Promise<void> {
  try {
    const queue = deps.queue ?? ((await getBoss()) as TimerQueue);
    const waiting = await queue.findJobs('automation.timer', { data: { leadId }, queued: true });
    const ids = waiting.filter((job) => job.data?.kind === 'no_reply').map((job) => job.id);
    if (ids.length) await queue.cancel('automation.timer', ids);
  } catch {
    // a stale job re-reads the messages and sends nothing
  }
}

export type TimerOutcome =
  | 'sent'
  | 'already_sent'
  | 'not_due'
  | 'replied'
  | 'superseded'
  | 'no_owner'
  | 'skipped'
  | 'missing';

/**
 * Runs when `automation.timer` fires. One bell and one email for the active manager who owns the lead.
 * A client user is never a recipient. A second run finds the bell and does not write another.
 */
export async function processTimer(
  raw: JobPayload<'automation.timer'>,
  deps: TimerDeps = {},
): Promise<TimerOutcome> {
  const data = jobs['automation.timer'].parse(raw);
  if (data.kind !== 'no_reply' || !data.since) return 'skipped';
  const now = deps.now ?? new Date();
  const since = new Date(data.since);
  const send = deps.send ?? enqueue;

  const result = await withSystem(data.projectId, async (tx) => {
    const [project] = await tx
      .select({
        name: projects.name,
        timezone: projects.timezone,
        businessHours: projects.businessHours,
        firstReplyMinutes: projects.firstReplyMinutes,
      })
      .from(projects)
      .where(eq(projects.id, data.projectId));
    if (!project) return { outcome: 'missing' as const };
    let due: Date;
    try {
      due = nextFireAt(
        since,
        project.firstReplyMinutes,
        toDailyHours(project.businessHours),
        project.timezone,
      );
    } catch {
      return { outcome: 'not_due' as const };
    }
    if (now < due) return { outcome: 'not_due' as const };

    const [lead] = await tx
      .select({
        ownerId: leads.ownerId,
        isTest: leads.isTest,
        contactId: leads.contactId,
      })
      .from(leads)
      .where(and(eq(leads.id, data.leadId), eq(leads.projectId, data.projectId)));
    if (!lead || lead.isTest) return { outcome: 'skipped' as const };
    if (!lead.ownerId) return { outcome: 'no_owner' as const };
    if (await repliedAfter(tx, data.projectId, lead.contactId, since)) {
      return { outcome: 'replied' as const };
    }
    if (await newerInbound(tx, data.projectId, lead.contactId, since)) {
      return { outcome: 'superseded' as const };
    }

    const [owner] = await tx
      .select({ id: users.id, email: users.email, locale: users.locale })
      .from(users)
      .where(
        and(eq(users.id, lead.ownerId), eq(users.role, 'manager'), eq(users.status, 'active')),
      );
    if (!owner) return { outcome: 'no_owner' as const };

    const [already] = await tx
      .select({ id: notifications.id })
      .from(notifications)
      .where(
        and(
          eq(notifications.projectId, data.projectId),
          eq(notifications.userId, owner.id),
          eq(notifications.kind, 'no_reply'),
          eq(notifications.refId, data.leadId),
          gte(notifications.createdAt, since),
        ),
      );
    if (!already) {
      await notifyTx(tx, {
        projectId: data.projectId,
        userIds: [owner.id],
        kind: 'no_reply',
        refId: data.leadId,
        email: true,
      });
    }
    return {
      outcome: already ? ('already_sent' as const) : ('sent' as const),
      owner,
      clientName: project.name,
    };
  });

  if (!('owner' in result) || !result.owner) return result.outcome;
  const owner = result.owner;
  const appUrl = deps.appUrl ?? getWorkerEnv().APP_URL;
  if (!appUrl) throw new Error('APP_URL is not set on the worker: no-reply emails need it');
  await send(
    'email.send',
    {
      to: owner.email,
      template: 'no_reply',
      locale: owner.locale,
      data: {
        clientName: result.clientName,
        link: appLink(appUrl, owner.locale, `/p/${data.projectId}/leads?lead=${data.leadId}`),
      },
    },
    { singletonKey: emailKey(data.leadId, data.since, owner.id), singletonSeconds: 86_400 },
  );
  return result.outcome;
}
