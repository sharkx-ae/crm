import { and, asc, desc, eq, sql } from 'drizzle-orm';
import type {
  BoardQuery,
  BoardResponse,
  MoveLeadStageResponse,
  Stage,
  StagesResponse,
} from '../../contracts/pipeline.ts';
import { AppError } from '../../lib/errors/index.ts';
import type { ResolvedSession } from '../../lib/http/route.ts';
import { emitChange, type Tx, withTenant } from '../../lib/tenant/index.ts';
import { type Actor, audit } from '../audit/index.ts';
import { actorOf } from '../auth/actor.ts';
import { users } from '../auth/schema.ts';
import { contacts } from '../contacts/schema.ts';
import { assertCan } from '../leads/index.ts';
import { leadEvents, leads } from '../leads/schema.ts';
import { pipelineStages } from './schema.ts';

const STAGE_CAP = 20;

async function loadStages(tx: Tx, projectId: string): Promise<Stage[]> {
  const rows = await tx
    .select({
      id: pipelineStages.id,
      name: pipelineStages.name,
      position: pipelineStages.position,
      leadCount:
        sql<number>`(select count(*)::int from leads where leads.stage_id = ${pipelineStages.id})`.mapWith(
          Number,
        ),
    })
    .from(pipelineStages)
    .where(eq(pipelineStages.projectId, projectId))
    .orderBy(asc(pipelineStages.position));
  return rows;
}

async function nameTaken(
  tx: Tx,
  projectId: string,
  name: string,
  exceptId?: string,
): Promise<boolean> {
  const rows = await tx
    .select({ id: pipelineStages.id })
    .from(pipelineStages)
    .where(
      and(
        eq(pipelineStages.projectId, projectId),
        sql`lower(${pipelineStages.name}) = lower(${name})`,
      ),
    );
  return rows.some((r) => r.id !== exceptId);
}

export async function listStages(
  session: ResolvedSession,
  projectId: string,
): Promise<StagesResponse> {
  assertCan(session, 'pipeline.manage', projectId);
  return withTenant(session, async (tx) => ({ stages: await loadStages(tx, projectId) }));
}

function uniqueViolation(err: unknown): { constraint?: string } | null {
  if (!err || typeof err !== 'object') return null;
  const row = err as { code?: string; constraint?: string; cause?: unknown };
  if (row.code === '23505') return row;
  return uniqueViolation(row.cause);
}

export async function createStage(
  session: ResolvedSession,
  projectId: string,
  name: string,
): Promise<Stage> {
  assertCan(session, 'pipeline.manage', projectId);
  // Two adds can read the same max position. Retry the loser of pipeline_stages_project_position_unique.
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      return await insertStage(session, projectId, name);
    } catch (err) {
      const unique = uniqueViolation(err);
      if (!unique || attempt === 4) throw err;
      if (unique.constraint?.includes('name')) {
        throw new AppError('CONFLICT', { details: { reason: 'name_taken' } });
      }
    }
  }
  throw new AppError('INTERNAL');
}

async function insertStage(
  session: ResolvedSession,
  projectId: string,
  name: string,
): Promise<Stage> {
  return withTenant(session, async (tx) => {
    const existing = await loadStages(tx, projectId);
    if (existing.length >= STAGE_CAP) {
      throw new AppError('VALIDATION', { details: { reason: 'stage_cap' } });
    }
    if (await nameTaken(tx, projectId, name)) {
      throw new AppError('CONFLICT', { details: { reason: 'name_taken' } });
    }
    const position = (existing.at(-1)?.position ?? 0) + 1;
    const [row] = await tx.insert(pipelineStages).values({ projectId, name, position }).returning({
      id: pipelineStages.id,
      name: pipelineStages.name,
      position: pipelineStages.position,
    });
    if (!row) throw new AppError('INTERNAL');
    await audit(tx, {
      actor: actorOf(session),
      action: 'stage.created',
      projectId,
      entity: 'pipeline_stage',
      entityId: row.id,
      meta: { position },
    });
    return { ...row, leadCount: 0 };
  });
}

export async function renameStage(
  session: ResolvedSession,
  projectId: string,
  id: string,
  name: string,
): Promise<Stage> {
  assertCan(session, 'pipeline.manage', projectId);
  return withTenant(session, async (tx) => {
    const [current] = await tx
      .select()
      .from(pipelineStages)
      .where(and(eq(pipelineStages.id, id), eq(pipelineStages.projectId, projectId)))
      .for('update');
    if (!current) throw new AppError('NOT_FOUND');
    if (await nameTaken(tx, projectId, name, id)) {
      throw new AppError('CONFLICT', { details: { reason: 'name_taken' } });
    }
    await tx.update(pipelineStages).set({ name }).where(eq(pipelineStages.id, id));
    await audit(tx, {
      actor: actorOf(session),
      action: 'stage.renamed',
      projectId,
      entity: 'pipeline_stage',
      entityId: id,
      meta: {},
    });
    const stages = await loadStages(tx, projectId);
    const next = stages.find((s) => s.id === id);
    if (!next) throw new AppError('INTERNAL');
    return next;
  });
}

export async function reorderStages(
  session: ResolvedSession,
  projectId: string,
  ids: string[],
): Promise<StagesResponse> {
  assertCan(session, 'pipeline.manage', projectId);
  return withTenant(session, async (tx) => {
    const current = await tx
      .select({ id: pipelineStages.id })
      .from(pipelineStages)
      .where(eq(pipelineStages.projectId, projectId))
      .for('update');
    const have = new Set(current.map((s) => s.id));
    if (
      ids.length !== have.size ||
      ids.some((id) => !have.has(id)) ||
      new Set(ids).size !== ids.length
    ) {
      throw new AppError('VALIDATION', { details: { reason: 'stages' } });
    }
    // Negative positions keep the unique (project, position) constraint happy while the order is rewritten.
    await tx
      .update(pipelineStages)
      .set({ position: sql`-${pipelineStages.position}` })
      .where(eq(pipelineStages.projectId, projectId));
    for (let i = 0; i < ids.length; i++) {
      await tx
        .update(pipelineStages)
        .set({ position: i + 1 })
        .where(and(eq(pipelineStages.id, ids[i] ?? ''), eq(pipelineStages.projectId, projectId)));
    }
    await audit(tx, {
      actor: actorOf(session),
      action: 'stage.reordered',
      projectId,
      entity: 'project',
      entityId: projectId,
      meta: { ids },
    });
    return { stages: await loadStages(tx, projectId) };
  });
}

export async function deleteStage(
  session: ResolvedSession,
  projectId: string,
  id: string,
  moveTo: string | undefined,
): Promise<StagesResponse> {
  assertCan(session, 'pipeline.manage', projectId);
  return withTenant(session, async (tx) => {
    const stages = await tx
      .select()
      .from(pipelineStages)
      .where(eq(pipelineStages.projectId, projectId))
      .for('update');
    if (stages.length <= 1 && stages.some((s) => s.id === id)) {
      throw new AppError('CONFLICT', { details: { reason: 'last_stage' } });
    }
    const from = stages.find((s) => s.id === id);
    if (!from) throw new AppError('NOT_FOUND');
    const sitting = await tx
      .select({ id: leads.id })
      .from(leads)
      .where(and(eq(leads.projectId, projectId), eq(leads.stageId, id)))
      .for('update');
    const target = moveTo ? stages.find((s) => s.id === moveTo) : undefined;
    if (sitting.length > 0 && (!target || target.id === id)) {
      throw new AppError('VALIDATION', { details: { reason: 'move_to_required' } });
    }
    if (target && sitting.length > 0) {
      await tx
        .update(leads)
        .set({ stageId: target.id })
        .where(and(eq(leads.projectId, projectId), eq(leads.stageId, id)));
      for (const lead of sitting) {
        await tx.insert(leadEvents).values({
          projectId,
          leadId: lead.id,
          kind: 'stage_changed',
          data: {
            fromStageId: from.id,
            toStageId: target.id,
            fromName: from.name,
            toName: target.name,
            via: 'stage_deleted',
          },
          actorKind: 'user',
          actorId: session.userId,
        });
        await emitChange(tx, 'lead', projectId, lead.id);
      }
    }
    await tx.delete(pipelineStages).where(eq(pipelineStages.id, id));
    await audit(tx, {
      actor: actorOf(session),
      action: 'stage.deleted',
      projectId,
      entity: 'pipeline_stage',
      entityId: id,
      meta: { moved: sitting.length, toStageId: target && sitting.length > 0 ? target.id : null },
    });
    return { stages: await loadStages(tx, projectId) };
  });
}

async function writeStageMove(
  tx: Tx,
  input: {
    projectId: string;
    leadId: string;
    stageId: string;
    actor: Actor;
  },
): Promise<MoveLeadStageResponse> {
  const [lead] = await tx
    .select({ id: leads.id, stageId: leads.stageId, status: leads.status })
    .from(leads)
    .where(and(eq(leads.id, input.leadId), eq(leads.projectId, input.projectId)))
    .for('update');
  if (!lead) throw new AppError('NOT_FOUND');
  const [to] = await tx
    .select({ id: pipelineStages.id, name: pipelineStages.name })
    .from(pipelineStages)
    .where(
      and(eq(pipelineStages.id, input.stageId), eq(pipelineStages.projectId, input.projectId)),
    );
  if (!to) throw new AppError('VALIDATION', { details: { reason: 'stage' } });
  const changed = lead.stageId !== to.id;
  if (changed) {
    const [from] = lead.stageId
      ? await tx
          .select({ id: pipelineStages.id, name: pipelineStages.name })
          .from(pipelineStages)
          .where(eq(pipelineStages.id, lead.stageId))
      : [];
    // stageChangedAt puts the card on top of the new stage: the board lists newest arrival first.
    await tx
      .update(leads)
      .set({ stageId: to.id, stageChangedAt: sql`now()` })
      .where(eq(leads.id, lead.id));
    await tx.insert(leadEvents).values({
      projectId: input.projectId,
      leadId: lead.id,
      kind: 'stage_changed',
      data: {
        fromStageId: from?.id ?? null,
        toStageId: to.id,
        fromName: from?.name ?? null,
        toName: to.name,
      },
      actorKind: input.actor.kind,
      actorId: input.actor.id ?? null,
    });
    await emitChange(tx, 'lead', input.projectId, lead.id);
  }
  await audit(tx, {
    actor: input.actor,
    action: 'lead.stage_changed',
    projectId: input.projectId,
    entity: 'lead',
    entityId: lead.id,
    meta: { from: lead.stageId, to: to.id, changed },
  });
  return { leadId: lead.id, stageId: to.id, changed };
}

/** Rule action "move stage". System actor. A stage move is not a trigger and this does not call the engine. */
export async function moveLeadStageTx(
  tx: Tx,
  input: { projectId: string; leadId: string; stageId: string; fromRule: true },
): Promise<MoveLeadStageResponse> {
  return writeStageMove(tx, { ...input, actor: { kind: 'system' } });
}

export async function moveLeadStage(
  session: ResolvedSession,
  projectId: string,
  leadId: string,
  stageId: string,
): Promise<MoveLeadStageResponse> {
  assertCan(session, 'lead.update', projectId);
  return withTenant(session, (tx) =>
    writeStageMove(tx, { projectId, leadId, stageId, actor: actorOf(session) }),
  );
}

export async function board(
  session: ResolvedSession,
  projectId: string,
  filter: BoardQuery = {},
): Promise<BoardResponse> {
  assertCan(session, 'pipeline.manage', projectId);
  // Dates are the project's own calendar days, so the day is read in its time zone.
  const day = sql`(${leads.createdAt} at time zone (select p.timezone from projects p where p.id = ${projectId}))::date`;
  const narrow = [
    filter.from ? sql`${day} >= ${filter.from}::date` : undefined,
    filter.to ? sql`${day} <= ${filter.to}::date` : undefined,
    filter.source ? eq(leads.source, filter.source) : undefined,
    filter.status ? eq(leads.status, filter.status) : undefined,
  ];
  return withTenant(session, async (tx) => {
    const stages = await tx
      .select({
        id: pipelineStages.id,
        name: pipelineStages.name,
        position: pipelineStages.position,
      })
      .from(pipelineStages)
      .where(eq(pipelineStages.projectId, projectId))
      .orderBy(asc(pipelineStages.position));
    const columns = [];
    for (const stage of stages) {
      const [totals] = await tx
        .select({ n: sql<number>`count(*)::int`.mapWith(Number) })
        .from(leads)
        .where(and(eq(leads.projectId, projectId), eq(leads.stageId, stage.id), ...narrow));
      const cards = await tx
        .select({
          id: leads.id,
          name: contacts.name,
          campaign: leads.campaign,
          status: leads.status,
          ownerName: users.name,
        })
        .from(leads)
        .innerJoin(contacts, eq(contacts.id, leads.contactId))
        .leftJoin(users, eq(users.id, leads.ownerId))
        .where(and(eq(leads.projectId, projectId), eq(leads.stageId, stage.id), ...narrow))
        // Newest arrival first: a card dropped on this stage is on top, and stays there after a reload.
        .orderBy(desc(sql`coalesce(${leads.stageChangedAt}, ${leads.createdAt})`), desc(leads.id))
        .limit(50);
      columns.push({ stage, total: totals?.n ?? 0, cards });
    }
    return { columns };
  });
}
