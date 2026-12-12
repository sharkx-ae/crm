import { and, asc, eq } from 'drizzle-orm';
import {
  type AutomationRule,
  type AutomationRulesResponse,
  type AutomationSettings,
  automationRule,
  type CreateAutomationRuleRequest,
  type PatchAutomationRuleRequest,
} from '../../contracts/automation.ts';
import { type Action, can } from '../../contracts/session.ts';
import { AppError } from '../../lib/errors/index.ts';
import type { ResolvedSession } from '../../lib/http/route.ts';
import type { Tx } from '../../lib/tenant/index.ts';
import { withTenant } from '../../lib/tenant/index.ts';
import { audit } from '../audit/index.ts';
import { actorOf } from '../auth/index.ts';
import { pipelineStages } from '../pipeline/schema.ts';
import { projects } from '../projects/schema.ts';
import { automationRules } from './schema.ts';

// Settings → Automation (F12). Staff only. The two fields stay off projectDetail.

function assertCan(session: ResolvedSession, action: Action, projectId: string): void {
  if (can(session, action, projectId)) return;
  const foreign = session.role === 'client' && !session.projectIds.includes(projectId);
  throw new AppError(foreign ? 'NOT_FOUND' : 'FORBIDDEN');
}

const columns = {
  roundRobin: projects.roundRobin,
  firstReplyMinutes: projects.firstReplyMinutes,
};

/** GET /projects/:projectId/automation. */
export async function getAutomationSettings(
  session: ResolvedSession,
  projectId: string,
): Promise<AutomationSettings> {
  assertCan(session, 'automation.manage', projectId);
  return withTenant(session, async (tx) => {
    const [row] = await tx.select(columns).from(projects).where(eq(projects.id, projectId));
    if (!row) throw new AppError('NOT_FOUND');
    return row;
  });
}

/** PATCH /projects/:projectId/automation. One audit row: the switch and the window, nothing else. */
export async function saveAutomationSettings(
  session: ResolvedSession,
  projectId: string,
  input: AutomationSettings,
): Promise<AutomationSettings> {
  assertCan(session, 'automation.manage', projectId);
  return withTenant(session, async (tx) => {
    const [row] = await tx
      .update(projects)
      .set({
        roundRobin: input.roundRobin,
        firstReplyMinutes: input.firstReplyMinutes,
        updatedAt: new Date(),
      })
      .where(eq(projects.id, projectId))
      .returning(columns);
    if (!row) throw new AppError('NOT_FOUND');
    await audit(tx, {
      actor: actorOf(session),
      action: 'automation.settings_saved',
      projectId,
      entity: 'project',
      entityId: projectId,
      meta: { roundRobin: row.roundRobin, firstReplyMinutes: row.firstReplyMinutes },
    });
    return row;
  });
}

function toRule(row: {
  id: string;
  trigger: string;
  conditions: unknown;
  actions: unknown;
  enabled: boolean;
  runCount: number;
  createdAt: Date | string;
}): AutomationRule {
  const createdAt = row.createdAt instanceof Date ? row.createdAt.toISOString() : row.createdAt;
  return automationRule.parse({ ...row, createdAt });
}

async function requireProject(tx: Tx, projectId: string): Promise<void> {
  const [project] = await tx
    .select({ id: projects.id })
    .from(projects)
    .where(eq(projects.id, projectId));
  if (!project) throw new AppError('NOT_FOUND');
}

async function assertStage(
  tx: Tx,
  projectId: string,
  input: CreateAutomationRuleRequest,
): Promise<void> {
  const action = input.actions[0];
  if (action.kind !== 'move_stage') return;
  const [stage] = await tx
    .select({ id: pipelineStages.id })
    .from(pipelineStages)
    .where(and(eq(pipelineStages.id, action.stageId), eq(pipelineStages.projectId, projectId)));
  if (!stage) throw new AppError('VALIDATION', { details: { reason: 'stage' } });
}

/** GET /projects/:projectId/automation/rules. Creation order. */
export async function listAutomationRules(
  session: ResolvedSession,
  projectId: string,
): Promise<AutomationRulesResponse> {
  assertCan(session, 'automation.manage', projectId);
  return withTenant(session, async (tx) => {
    await requireProject(tx, projectId);
    const rows = await tx
      .select()
      .from(automationRules)
      .where(eq(automationRules.projectId, projectId))
      .orderBy(asc(automationRules.createdAt), asc(automationRules.id))
      .limit(200);
    return { rules: rows.map(toRule) };
  });
}

/** POST /projects/:projectId/automation/rules. One audit row, no lead data. */
export async function createAutomationRule(
  session: ResolvedSession,
  projectId: string,
  input: CreateAutomationRuleRequest,
): Promise<AutomationRule> {
  assertCan(session, 'automation.manage', projectId);
  return withTenant(session, async (tx) => {
    await requireProject(tx, projectId);
    await assertStage(tx, projectId, input);
    const [row] = await tx
      .insert(automationRules)
      .values({
        projectId,
        trigger: input.trigger,
        conditions: input.conditions,
        actions: [...input.actions],
        enabled: input.enabled,
      })
      .returning();
    if (!row) throw new AppError('INTERNAL');
    await audit(tx, {
      actor: actorOf(session),
      action: 'automation.rule_saved',
      projectId,
      entity: 'automation_rule',
      entityId: row.id,
      meta: { ruleId: row.id, enabled: row.enabled, trigger: row.trigger },
    });
    return toRule(row);
  });
}

/** PATCH /projects/:projectId/automation/rules/:ruleId. A toggle or a full edit. */
export async function updateAutomationRule(
  session: ResolvedSession,
  projectId: string,
  ruleId: string,
  input: PatchAutomationRuleRequest,
): Promise<AutomationRule> {
  assertCan(session, 'automation.manage', projectId);
  return withTenant(session, async (tx) => {
    const [existing] = await tx
      .select({ id: automationRules.id })
      .from(automationRules)
      .where(and(eq(automationRules.id, ruleId), eq(automationRules.projectId, projectId)));
    if (!existing) throw new AppError('NOT_FOUND');
    if ('trigger' in input) await assertStage(tx, projectId, input);
    const [row] = await tx
      .update(automationRules)
      .set(
        'trigger' in input
          ? {
              trigger: input.trigger,
              conditions: input.conditions,
              actions: [...input.actions],
              enabled: input.enabled,
            }
          : { enabled: input.enabled },
      )
      .where(eq(automationRules.id, ruleId))
      .returning();
    if (!row) throw new AppError('NOT_FOUND');
    await audit(tx, {
      actor: actorOf(session),
      action: 'automation.rule_saved',
      projectId,
      entity: 'automation_rule',
      entityId: row.id,
      meta: { ruleId: row.id, enabled: row.enabled, trigger: row.trigger },
    });
    return toRule(row);
  });
}
