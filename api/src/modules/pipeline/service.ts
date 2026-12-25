import { and, asc, eq, sql } from 'drizzle-orm';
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
import { changeFeed } from '../../lib/tenant/schema.ts';
import { type Actor, audit } from '../audit/index.ts';
import { actorOf } from '../auth/actor.ts';
import { assertCan, leadEffectiveSource } from '../leads/index.ts';
import { leadEvents, leads } from '../leads/schema.ts';
import { pipelineStages } from './schema.ts';

const STAGE_CAP = 20;
/** Stay under Postgres bind-param limits when relocating leads off a deleted stage. */
const DELETE_STAGE_CHUNK = 500;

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
    if (ids.length > 0) {
      const cases = sql.join(
        ids.map((id, i) => sql`when ${pipelineStages.id} = ${id}::uuid then ${i + 1}`),
        sql` `,
      );
      await tx
        .update(pipelineStages)
        .set({ position: sql`case ${cases} else ${pipelineStages.position} end` })
        .where(eq(pipelineStages.projectId, projectId));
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
      for (let i = 0; i < sitting.length; i += DELETE_STAGE_CHUNK) {
        const chunk = sitting.slice(i, i + DELETE_STAGE_CHUNK);
        await tx.insert(leadEvents).values(
          chunk.map((lead) => ({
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
            actorKind: 'user' as const,
            actorId: session.userId,
          })),
        );
        await tx.insert(changeFeed).values(
          chunk.map((lead) => ({
            projectId,
            kind: 'lead' as const,
            refId: lead.id,
          })),
        );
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
    // A test lead is never shown (L7), and deleteLead refuses it.
    eq(leads.isTest, false),
    filter.from ? sql`${day} >= ${filter.from}::date` : undefined,
    filter.to ? sql`${day} <= ${filter.to}::date` : undefined,
    filter.source ? sql`${leadEffectiveSource()} = ${filter.source}` : undefined,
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
    if (stages.length === 0) return { columns: [] };

    const countRows = await tx
      .select({
        stageId: leads.stageId,
        n: sql<number>`count(*)::int`.mapWith(Number),
      })
      .from(leads)
      .where(and(eq(leads.projectId, projectId), sql`${leads.stageId} is not null`, ...narrow))
      .groupBy(leads.stageId);

    const totalsByStage = new Map<string, number>();
    for (const r of countRows) {
      if (r.stageId) totalsByStage.set(r.stageId, r.n);
    }

    type CardRow = {
      stage_id: string;
      id: string;
      name: string | null;
      campaign: string | null;
      source: BoardResponse['columns'][number]['cards'][number]['source'];
      created_at: string | Date;
      status: BoardResponse['columns'][number]['cards'][number]['status'];
      owner_name: string | null;
    };
    // The same date, source and status filters as the counts. `leads` is not aliased here: the filter fragments are
    // drizzle column references and render as "leads"."column".
    const narrowSql = narrow.filter((c): c is NonNullable<typeof c> => c !== undefined);
    const narrowWhere = narrowSql.length > 0 ? sql` and ${sql.join(narrowSql, sql` and `)}` : sql``;
    const cardRes = await tx.execute<CardRow>(sql`
      select stage_id, id, name, campaign, source, created_at, status, owner_name
      from (
        select leads.stage_id, leads.id, c.name, leads.campaign, ${leadEffectiveSource()} as source,
               leads.created_at, leads.status, u.name as owner_name,
               row_number() over (partition by leads.stage_id order by coalesce(leads.stage_changed_at, leads.created_at) desc, leads.id desc) as rn
        from leads
        inner join contacts c on c.id = leads.contact_id
        left join users u on u.id = leads.owner_id
        where leads.project_id = ${projectId}::uuid and leads.stage_id is not null${narrowWhere}
      ) ranked
      where rn <= 50
      order by stage_id, rn`);

    const cardsByStage = new Map<string, BoardResponse['columns'][number]['cards']>();
    for (const r of cardRes.rows) {
      const list = cardsByStage.get(r.stage_id) ?? [];
      list.push({
        id: r.id,
        name: r.name,
        campaign: r.campaign,
        source: r.source,
        createdAt: new Date(r.created_at).toISOString(),
        status: r.status,
        ownerName: r.owner_name,
      });
      cardsByStage.set(r.stage_id, list);
    }

    return {
      columns: stages.map((stage) => ({
        stage,
        total: totalsByStage.get(stage.id) ?? 0,
        cards: cardsByStage.get(stage.id) ?? [],
      })),
    };
  });
}
