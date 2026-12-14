import { AsyncLocalStorage } from 'node:async_hooks';
import { and, asc, eq, sql } from 'drizzle-orm';
import { automationRule, type RuleAction } from '../../contracts/automation.ts';
import type { LeadStatus, Source } from '../../contracts/common.ts';
import { automationEnabled } from '../../lib/env.ts';
import { reportError } from '../../lib/errors/index.ts';
import { type Tx, withSystem } from '../../lib/tenant/index.ts';
import { leads } from '../leads/schema.ts';
import { automationRules } from './schema.ts';

// One pass over the rules that match one event (F12). The rows are read once, in creation order, so a
// rule that a pass inserts cannot join this pass. Each action then commits on its own: a throw rolls
// that rule back and the next rule still runs. Actions run with `fromRule`: a stage move is not an
// event, and a call back into this function during the pass does nothing. A test lead matches nothing.
// `run_count` goes up by one when that rule's action returns. A firing timer writes no audit row.

const passing = new AsyncLocalStorage<true>();

export type RuleEvent = {
  projectId: string;
  leadId: string;
  now?: Date;
} & (
  | { kind: 'new_lead'; source: Source }
  | { kind: 'no_reply'; ruleId?: string }
  | { kind: 'status_changed'; status: LeadStatus }
  | { kind: 'unreviewed'; ruleId?: string }
);

export type RuleEffect = {
  projectId: string;
  leadId: string;
  ruleId: string;
  action: RuleAction;
  fromRule: true;
  now: Date;
};

export type RuleResult = { taskId: string; dueAt: Date } | undefined | null;

export type RulePerformer = (tx: Tx, effect: RuleEffect) => Promise<RuleResult>;

type StoredRule = {
  id: string;
  trigger: string;
  conditions: unknown;
  actions: unknown;
  enabled: boolean;
  runCount: number;
  createdAt: Date | string;
};

function asIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function matches(
  rule: { id: string; trigger: string },
  event: RuleEvent,
  parsed: { trigger: string },
): boolean {
  if (parsed.trigger !== event.kind) return false;
  if ((event.kind === 'no_reply' || event.kind === 'unreviewed') && event.ruleId) {
    return event.ruleId === rule.id;
  }
  return true;
}

function conditionsMatch(
  parsed: ReturnType<typeof automationRule.parse>,
  event: RuleEvent,
): boolean {
  if (parsed.trigger === 'new_lead' && event.kind === 'new_lead') {
    return parsed.conditions.sources.includes(event.source);
  }
  if (parsed.trigger === 'status_changed' && event.kind === 'status_changed') {
    return parsed.conditions.status === event.status;
  }
  return parsed.trigger === event.kind;
}

/** The four rule actions. Imported at call time so a lead ingest can call `runRules` without a cycle. */
export async function applyRuleAction(tx: Tx, effect: RuleEffect): Promise<RuleResult> {
  const { projectId, leadId, action, now } = effect;
  switch (action.kind) {
    case 'assign': {
      const { assignLeadTx } = await import('../leads/index.ts');
      await assignLeadTx(tx, { projectId, leadId, fromRule: true });
      return;
    }
    case 'notify': {
      const { notifyLeadOwnerTx } = await import('../notifications/index.ts');
      await notifyLeadOwnerTx(tx, { projectId, leadId, fromRule: true });
      return;
    }
    case 'create_task': {
      const { createTaskTx } = await import('../tasks/index.ts');
      const created = await createTaskTx(tx, {
        projectId,
        leadId,
        title: action.title,
        now,
        fromRule: true,
      });
      return created ? { taskId: created.id, dueAt: created.dueAt } : null;
    }
    case 'move_stage': {
      const { moveLeadStageTx } = await import('../pipeline/index.ts');
      await moveLeadStageTx(tx, { projectId, leadId, stageId: action.stageId, fromRule: true });
      return;
    }
    default: {
      const _never: never = action;
      return _never;
    }
  }
}

/**
 * Runs every enabled rule that matches `event`, in `created_at, id` order.
 * Returns the rule ids that ran. A test lead, a missing lead, and a re-entrant call return none.
 */
export async function runRules(
  event: RuleEvent,
  deps: { perform?: RulePerformer } = {},
): Promise<string[]> {
  if (!automationEnabled()) return [];
  if (passing.getStore()) return [];
  const { ran, reminders } = await passing.run(true, () =>
    pass(event, deps.perform ?? applyRuleAction),
  );
  if (reminders.length > 0) {
    const { scheduleReminder } = await import('../tasks/index.ts');
    for (const reminder of reminders) {
      await scheduleReminder(event.projectId, reminder.taskId, reminder.dueAt);
    }
  }
  return ran;
}

async function pass(
  event: RuleEvent,
  perform: RulePerformer,
): Promise<{ ran: string[]; reminders: { taskId: string; dueAt: Date }[] }> {
  const planned = await withSystem(event.projectId, async (tx) => {
    const [lead] = await tx
      .select({ isTest: leads.isTest })
      .from(leads)
      .where(and(eq(leads.id, event.leadId), eq(leads.projectId, event.projectId)));
    if (!lead || lead.isTest) return [];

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
      .where(and(eq(automationRules.projectId, event.projectId), eq(automationRules.enabled, true)))
      .orderBy(asc(automationRules.createdAt), asc(automationRules.id));

    const matched: NonNullable<ReturnType<typeof parseRow>>[] = [];
    for (const row of rows) {
      const parsed = parseRow(row);
      if (!parsed) continue;
      if (!matches(row, event, parsed) || !conditionsMatch(parsed, event)) continue;
      matched.push(parsed);
    }
    return matched;
  });

  const ran: string[] = [];
  const reminders: { taskId: string; dueAt: Date }[] = [];
  const now = event.now ?? new Date();
  for (const parsed of planned) {
    try {
      const result = await withSystem(event.projectId, async (tx) => {
        const outcome = await perform(tx, {
          projectId: event.projectId,
          leadId: event.leadId,
          ruleId: parsed.id,
          action: parsed.actions[0],
          fromRule: true,
          now,
        });
        await tx
          .update(automationRules)
          .set({ runCount: sql`${automationRules.runCount} + 1` })
          .where(eq(automationRules.id, parsed.id));
        return outcome ?? null;
      });
      if (result?.taskId && result.dueAt) reminders.push(result);
      ran.push(parsed.id);
    } catch (err) {
      // The action's writes roll back with its transaction. The name only: a message can echo a phone.
      await reportError({
        source: 'api',
        fingerprint: 'automation:rule',
        message: err instanceof Error ? err.name : 'rules failed',
        context: { projectId: event.projectId, ruleId: parsed.id },
      });
    }
  }
  return { ran, reminders };
}

function parseRow(row: StoredRule) {
  const parsed = automationRule.safeParse({
    id: row.id,
    trigger: row.trigger,
    conditions: row.conditions,
    actions: row.actions,
    enabled: row.enabled,
    runCount: row.runCount,
    createdAt: asIso(row.createdAt),
  });
  return parsed.success ? parsed.data : null;
}
