import { and, eq, gt, gte, ne } from 'drizzle-orm';
import { automationRule } from '../../contracts/automation.ts';
import { type JobPayload, jobs } from '../../contracts/jobs.ts';
import { automationEnabled, getWorkerEnv } from '../../lib/env.ts';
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
import { runRules } from './engine.ts';
import { nextFireAt } from './hours.ts';
import { automationRules } from './schema.ts';

// Built-in no-reply alert (F12). The job stores an absolute instant (`startAfter`). Saving hours or the
// reply window later does not move that instant and must not drop the alert: the handler does not
// recompute it. It re-reads the lead and the messages, so a missed cancel sends nothing.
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
  appUrl?: string;
  send?: Send;
  queue?: TimerQueue;
  /** Injected clock for a rule the timer runs. The built-in alert does not read it. */
  now?: Date;
};

const timerKey = (leadId: string, since: string) => `no-reply:${leadId}:${since}`;
const ruleTimerKey = (leadId: string, ruleId: string, since: string) =>
  `no-reply-rule:${leadId}:${ruleId}:${since}`;
const unreviewedKey = (leadId: string, ruleId: string) => `unreviewed:${leadId}:${ruleId}`;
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
  if (!automationEnabled()) return null;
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
 * One waiting job per enabled no-reply rule. The built-in alert stays its own job.
 * A test lead queues nothing. The handler runs the rule; this function does not.
 */
export async function scheduleRuleTimers(
  input: { projectId: string; leadId: string; since: Date },
  deps: TimerDeps = {},
): Promise<void> {
  if (!automationEnabled()) return;
  const send = deps.send ?? enqueue;
  const since = input.since.toISOString();
  try {
    const queued = await withSystem(input.projectId, async (tx) => {
      const [lead] = await tx
        .select({ isTest: leads.isTest })
        .from(leads)
        .where(and(eq(leads.id, input.leadId), eq(leads.projectId, input.projectId)));
      if (!lead || lead.isTest) return [];
      const [project] = await tx
        .select({
          timezone: projects.timezone,
          businessHours: projects.businessHours,
        })
        .from(projects)
        .where(eq(projects.id, input.projectId));
      if (!project) return [];
      const rows = await tx
        .select({
          id: automationRules.id,
          trigger: automationRules.trigger,
          conditions: automationRules.conditions,
          actions: automationRules.actions,
          enabled: automationRules.enabled,
          runCount: automationRules.runCount,
          createdAt: automationRules.createdAt,
        })
        .from(automationRules)
        .where(
          and(
            eq(automationRules.projectId, input.projectId),
            eq(automationRules.enabled, true),
            eq(automationRules.trigger, 'no_reply'),
          ),
        );
      const hours = toDailyHours(project.businessHours);
      const jobsForRules: { ruleId: string; startAfter: Date }[] = [];
      for (const row of rows) {
        const parsed = automationRule.safeParse({
          ...row,
          createdAt: row.createdAt instanceof Date ? row.createdAt.toISOString() : row.createdAt,
        });
        if (!parsed.success || parsed.data.trigger !== 'no_reply') continue;
        jobsForRules.push({
          ruleId: parsed.data.id,
          startAfter: nextFireAt(
            input.since,
            parsed.data.conditions.minutes,
            hours,
            project.timezone,
          ),
        });
      }
      return jobsForRules;
    });
    for (const job of queued) {
      await send(
        'automation.timer',
        {
          projectId: input.projectId,
          leadId: input.leadId,
          since,
          kind: 'no_reply',
          ruleId: job.ruleId,
        },
        { startAfter: job.startAfter, singletonKey: ruleTimerKey(input.leadId, job.ruleId, since) },
      );
    }
  } catch (err) {
    await reportError({
      source: 'api',
      fingerprint: 'automation:schedule-rule-timer',
      message: `could not queue a no-reply rule (${err instanceof Error ? err.name : 'error'})`,
      context: { projectId: input.projectId, leadId: input.leadId },
    });
  }
}

/**
 * One waiting job per enabled unreviewed rule, counted from when the lead arrived.
 * N hours are N×60 open minutes, so a closed night pauses the clock the same way N minutes do.
 * A test lead, a lead that is no longer `new`, and a disabled rule queue nothing.
 */
export async function scheduleUnreviewed(
  input: { projectId: string; leadId: string; since: Date },
  deps: TimerDeps = {},
): Promise<void> {
  if (!automationEnabled()) return;
  const send = deps.send ?? enqueue;
  const since = input.since.toISOString();
  try {
    const queued = await withSystem(input.projectId, async (tx) => {
      const [lead] = await tx
        .select({ isTest: leads.isTest, status: leads.status })
        .from(leads)
        .where(and(eq(leads.id, input.leadId), eq(leads.projectId, input.projectId)));
      if (!lead || lead.isTest || lead.status !== 'new') return [];
      const [project] = await tx
        .select({
          timezone: projects.timezone,
          businessHours: projects.businessHours,
        })
        .from(projects)
        .where(eq(projects.id, input.projectId));
      if (!project) return [];
      const rows = await tx
        .select({
          id: automationRules.id,
          trigger: automationRules.trigger,
          conditions: automationRules.conditions,
          actions: automationRules.actions,
          enabled: automationRules.enabled,
          runCount: automationRules.runCount,
          createdAt: automationRules.createdAt,
        })
        .from(automationRules)
        .where(
          and(
            eq(automationRules.projectId, input.projectId),
            eq(automationRules.enabled, true),
            eq(automationRules.trigger, 'unreviewed'),
          ),
        );
      const hours = toDailyHours(project.businessHours);
      const jobsForRules: { ruleId: string; startAfter: Date }[] = [];
      for (const row of rows) {
        const parsed = automationRule.safeParse({
          ...row,
          createdAt: row.createdAt instanceof Date ? row.createdAt.toISOString() : row.createdAt,
        });
        if (!parsed.success || parsed.data.trigger !== 'unreviewed') continue;
        jobsForRules.push({
          ruleId: parsed.data.id,
          startAfter: nextFireAt(
            input.since,
            parsed.data.conditions.hours * 60,
            hours,
            project.timezone,
          ),
        });
      }
      return jobsForRules;
    });
    for (const job of queued) {
      await send(
        'automation.timer',
        {
          projectId: input.projectId,
          leadId: input.leadId,
          since,
          kind: 'unreviewed',
          ruleId: job.ruleId,
        },
        { startAfter: job.startAfter, singletonKey: unreviewedKey(input.leadId, job.ruleId) },
      );
    }
  } catch (err) {
    await reportError({
      source: 'api',
      fingerprint: 'automation:schedule-unreviewed',
      message: `could not queue an unreviewed rule (${err instanceof Error ? err.name : 'error'})`,
      context: { projectId: input.projectId, leadId: input.leadId },
    });
  }
}

/** Drops a waiting unreviewed job. A mark that wins the race leaves the handler to send nothing. */
export async function cancelUnreviewed(leadId: string, deps: TimerDeps = {}): Promise<void> {
  try {
    const queue = deps.queue ?? ((await getBoss()) as TimerQueue);
    const waiting = await queue.findJobs('automation.timer', { data: { leadId }, queued: true });
    const ids = waiting.filter((job) => job.data?.kind === 'unreviewed').map((job) => job.id);
    if (ids.length) await queue.cancel('automation.timer', ids);
  } catch {
    // a stale job re-reads the lead and sends nothing
  }
}

/**
 * After a stored message commits. A live inbound arms the built-in alert and each no-reply rule.
 * A live outbound drops them. History never starts a timer. A test lead is ignored.
 * Unreviewed rules are not armed here: they start when the lead is created, and a mark drops them.
 */
export async function onLiveMessage(
  input: {
    projectId: string;
    leadId: string;
    direction: 'in' | 'out';
    origin: 'customer' | 'app' | 'history' | 'crm';
    ts: Date;
  },
  deps: TimerDeps = {},
): Promise<void> {
  if (!automationEnabled()) return;
  if (input.origin === 'history') return;
  if (input.direction === 'in') {
    await scheduleNoReply(
      { projectId: input.projectId, leadId: input.leadId, since: input.ts },
      deps,
    );
    await scheduleRuleTimers(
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

/** An unreviewed rule's timer. The lead must still be `new`. No built-in bell or email. */
async function runUnreviewedTimer(
  data: { projectId: string; leadId: string; ruleId: string },
  deps: TimerDeps,
): Promise<TimerOutcome> {
  const gate = await withSystem(data.projectId, async (tx) => {
    const [project] = await tx
      .select({ id: projects.id })
      .from(projects)
      .where(eq(projects.id, data.projectId));
    if (!project) return 'missing' as const;
    const [lead] = await tx
      .select({ isTest: leads.isTest, status: leads.status })
      .from(leads)
      .where(and(eq(leads.id, data.leadId), eq(leads.projectId, data.projectId)));
    if (!lead || lead.isTest || lead.status !== 'new') return 'skipped' as const;
    return 'go' as const;
  });
  if (gate !== 'go') return gate;
  const ran = await runRules({
    projectId: data.projectId,
    leadId: data.leadId,
    kind: 'unreviewed',
    ruleId: data.ruleId,
    now: deps.now,
  });
  return ran.length > 0 ? 'sent' : 'skipped';
}

/** A rule's own timer. Same reply checks as the built-in alert, then that one rule. No built-in bell or email. */
async function runRuleTimer(
  data: { projectId: string; leadId: string; since: string; ruleId: string },
  deps: TimerDeps,
): Promise<TimerOutcome> {
  const since = new Date(data.since);
  const gate = await withSystem(data.projectId, async (tx) => {
    const [project] = await tx
      .select({ id: projects.id })
      .from(projects)
      .where(eq(projects.id, data.projectId));
    if (!project) return 'missing' as const;
    const [lead] = await tx
      .select({ isTest: leads.isTest, contactId: leads.contactId })
      .from(leads)
      .where(and(eq(leads.id, data.leadId), eq(leads.projectId, data.projectId)));
    if (!lead || lead.isTest) return 'skipped' as const;
    if (await repliedAfter(tx, data.projectId, lead.contactId, since)) return 'replied' as const;
    if (await newerInbound(tx, data.projectId, lead.contactId, since)) return 'superseded' as const;
    return 'go' as const;
  });
  if (gate !== 'go') return gate;
  const ran = await runRules({
    projectId: data.projectId,
    leadId: data.leadId,
    kind: 'no_reply',
    ruleId: data.ruleId,
    now: deps.now,
  });
  return ran.length > 0 ? 'sent' : 'skipped';
}

export type TimerOutcome =
  | 'sent'
  | 'already_sent'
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
  if (!automationEnabled()) return 'skipped';
  if (!data.since) return 'skipped';
  if (data.kind === 'unreviewed') {
    if (!data.ruleId) return 'skipped';
    return runUnreviewedTimer(
      { projectId: data.projectId, leadId: data.leadId, ruleId: data.ruleId },
      deps,
    );
  }
  if (data.kind !== 'no_reply') return 'skipped';
  if (data.ruleId) {
    return runRuleTimer(
      {
        projectId: data.projectId,
        leadId: data.leadId,
        since: data.since,
        ruleId: data.ruleId,
      },
      deps,
    );
  }
  const since = new Date(data.since);
  const send = deps.send ?? enqueue;

  const result = await withSystem(data.projectId, async (tx) => {
    const [project] = await tx
      .select({ name: projects.name })
      .from(projects)
      .where(eq(projects.id, data.projectId));
    if (!project) return { outcome: 'missing' as const };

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
