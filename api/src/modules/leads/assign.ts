import { and, asc, eq, sql } from 'drizzle-orm';
import type { AssignLeadRequest, StaffLeadRow } from '../../contracts/leads.ts';
import { AppError } from '../../lib/errors/index.ts';
import type { ResolvedSession } from '../../lib/http/route.ts';
import { emitChange, type Tx, withTenant } from '../../lib/tenant/index.ts';
import { audit } from '../audit/index.ts';
import { actorOf } from '../auth/index.ts';
import { users } from '../auth/schema.ts';
import { projects } from '../projects/schema.ts';
import { assertCan } from './access.ts';
import { findLeadRecord } from './detail.ts';
import { projectLead } from './projection.ts';
import { leadEvents, leads } from './schema.ts';

// Round-robin among active managers, across all clients (F4a S3). Each client keeps its own cursor (the manager who
// got its last lead); the next lead goes to the next active manager after the cursor, wrapping around. Client users,
// the super admin and disabled or invited managers are never picked. `nextManager` locks the client row.

async function chooseNextManager(tx: Tx, projectId: string): Promise<string | null> {
  // Disabled and invited managers stay in this order. The next lead goes to the next active
  // manager after the cursor, including when that cursor manager is disabled or invited.
  const managers = await tx
    .select({ id: users.id, status: users.status })
    .from(users)
    .where(eq(users.role, 'manager'))
    .orderBy(asc(users.createdAt), asc(users.id));
  const [project] = await tx
    .select({ cursor: projects.assignCursor })
    .from(projects)
    .where(eq(projects.id, projectId));
  const at = managers.findIndex((m) => m.id === project?.cursor);
  const start = at === -1 ? 0 : at + 1;
  let next: string | null = null;
  for (let i = 0; i < managers.length; i++) {
    const row = managers[(start + i) % managers.length];
    if (row?.status === 'active') {
      next = row.id;
      break;
    }
  }
  return next;
}

/**
 * The next active manager, and the cursor moves to them. Nobody active: the cursor stays.
 * Serializes cursor updates via a dedicated round-robin advisory lock (consistent lock order: leads -> rr -> projects).
 */
export async function nextManager(tx: Tx, projectId: string): Promise<string | null> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`rr:${projectId}`}, 0))`);
  const [project] = await tx
    .select({ id: projects.id })
    .from(projects)
    .where(eq(projects.id, projectId));
  if (!project) return null;
  const next = await peekNextManager(tx, projectId);
  if (!next) return null;
  await tx.update(projects).set({ assignCursor: next }).where(eq(projects.id, projectId));
  return next;
}

/**
 * The manager `nextManager` would pick, without moving the cursor.
 * A rule that only needs a task assignee uses this so a lead's turn is not skipped.
 */
export async function peekNextManager(tx: Tx, projectId: string): Promise<string | null> {
  return chooseNextManager(tx, projectId);
}

/**
 * Rule action "assign". Calls `nextManager` only when the lead has no owner, so a lead round-robin
 * already placed does not take a second turn. System actor. Does not call the rules engine.
 */
export async function assignLeadTx(
  tx: Tx,
  input: { projectId: string; leadId: string; fromRule: true },
): Promise<void> {
  const [current] = await tx
    .select({ ownerId: leads.ownerId })
    .from(leads)
    .where(
      and(
        eq(leads.id, input.leadId),
        eq(leads.projectId, input.projectId),
        eq(leads.isTest, false),
      ),
    )
    .for('update');
  if (!current || current.ownerId) return;

  const ownerId = await nextManager(tx, input.projectId);
  if (!ownerId) return;

  await tx.update(leads).set({ ownerId }).where(eq(leads.id, input.leadId));
  await tx.insert(leadEvents).values({
    projectId: input.projectId,
    leadId: input.leadId,
    kind: 'assigned',
    data: { from: null, to: ownerId },
    actorKind: 'system',
    actorId: null,
  });
  await audit(tx, {
    actor: { kind: 'system' },
    action: 'lead.assigned',
    projectId: input.projectId,
    entity: 'lead',
    entityId: input.leadId,
    meta: { from: null, to: ownerId },
  });
  await emitChange(tx, 'lead', input.projectId, input.leadId);
}

/**
 * POST /leads/:id/assign (F4b S3, staff only). The owner must be an active manager; null unassigns. One transaction:
 * the owner, an `assigned` event (data { from, to }), one audit row and the change feed. Assigning the owner it
 * already has changes nothing and writes one audit row marked noop (F4b §4.1). Status is never touched here.
 */
export async function assignLead(
  session: ResolvedSession,
  id: string,
  body: AssignLeadRequest,
): Promise<{ lead: StaffLeadRow }> {
  const { projectId, ownerId } = body;
  assertCan(session, 'lead.assign', projectId);

  return withTenant(session, async (tx) => {
    const [current] = await tx
      .select({ ownerId: leads.ownerId })
      .from(leads)
      .where(and(eq(leads.id, id), eq(leads.projectId, projectId), eq(leads.isTest, false)))
      .for('update');
    if (!current) throw new AppError('NOT_FOUND');

    if (ownerId) {
      const [owner] = await tx
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.id, ownerId), eq(users.role, 'manager'), eq(users.status, 'active')));
      if (!owner) {
        throw new AppError('VALIDATION', {
          details: { issues: [{ path: 'ownerId', code: 'not_an_active_manager' }] },
        });
      }
    }

    const actor = actorOf(session);
    const entry = { actor, projectId, entity: 'lead', entityId: id };
    if (current.ownerId === ownerId) {
      await audit(tx, { ...entry, action: 'lead.assigned', meta: { noop: true } });
    } else {
      await tx.update(leads).set({ ownerId }).where(eq(leads.id, id));
      await tx.insert(leadEvents).values({
        projectId,
        leadId: id,
        kind: 'assigned',
        data: { from: current.ownerId, to: ownerId },
        actorKind: actor.kind,
        actorId: session.userId,
      });
      await audit(tx, {
        ...entry,
        action: 'lead.assigned',
        meta: { from: current.ownerId, to: ownerId },
      });
      await emitChange(tx, 'lead', projectId, id);
    }

    const record = await findLeadRecord(tx, projectId, id);
    const one = record && projectLead(session, record);
    if (!one || one.view !== 'staff') throw new AppError('NOT_FOUND');
    return { lead: one.lead };
  });
}
