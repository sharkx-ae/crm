import { AsyncLocalStorage } from 'node:async_hooks';
import { and, asc, eq, sql } from 'drizzle-orm';
import { automationRule, type RuleAction } from '../../contracts/automation.ts';
import type { LeadStatus, Source } from '../../contracts/common.ts';
import { type Tx, withSystem } from '../../lib/tenant/index.ts';
import { leads } from '../leads/schema.ts';
import { automationRules } from './schema.ts';

// One pass over the rules that match one event (F12). The rows are read once, in creation order, so a
// rule that a pass inserts cannot join this pass. Actions run with `fromRule`: a stage move is not an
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

export type RulePerformer = (tx: Tx, effect: RuleEffect) => Promise<void>;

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

/** T9 replaces this with assign, notify, create task, and move stage. */
export async function applyRuleAction(_tx: Tx, _effect: RuleEffect): Promise<void> {}

/**
 * Runs every enabled rule that matches `event`, in `created_at, id` order.
 * Returns the rule ids that ran. A test lead, a missing lead, and a re-entrant call return none.
 */
export async function runRules(
  event: RuleEvent,
  deps: { perform?: RulePerformer } = {},
): Promise<string[]> {
  if (passing.getStore()) return [];
  return passing.run(true, () => pass(event, deps.perform ?? applyRuleAction));
}

async function pass(event: RuleEvent, perform: RulePerformer): Promise<string[]> {
  return withSystem(event.projectId, async (tx) => {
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

    const ran: string[] = [];
    const now = event.now ?? new Date();
    for (const row of rows) {
      const parsed = parseRow(row);
      if (!parsed) continue;
      if (!matches(row, event, parsed) || !conditionsMatch(parsed, event)) continue;
      const action = parsed.actions[0];
      await perform(tx, {
        projectId: event.projectId,
        leadId: event.leadId,
        ruleId: parsed.id,
        action,
        fromRule: true,
        now,
      });
      await tx
        .update(automationRules)
        .set({ runCount: sql`${automationRules.runCount} + 1` })
        .where(eq(automationRules.id, parsed.id));
      ran.push(parsed.id);
    }
    return ran;
  });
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
