import { and, eq } from 'drizzle-orm';
import type { AssignLeadRequest, ClientLeadRow } from '../../contracts/leads.ts';
import { AppError } from '../../lib/errors/index.ts';
import type { ResolvedSession } from '../../lib/http/route.ts';
import { emitChange, type Tx } from '../../lib/tenant/index.ts';
import { audit } from '../audit/index.ts';
import { actorOf } from '../auth/index.ts';
import { assertCan, withProject } from './access.ts';
import { findLeadRecord } from './detail.ts';
import { defaultOwner, projectOwners } from './owners.ts';
import { toClientLead } from './projection.ts';
import { leadEvents, leads } from './schema.ts';

// Assigning a lead to one of the client's own users (R16), by a rule or by hand.

/**
 * Rule action "assign". Gives a lead without an owner to the client's only active user; with several (or none) it
 * stays unassigned. System actor. Does not call the rules engine.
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

  const ownerId = await defaultOwner(tx, input.projectId);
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
 * POST /leads/:id/assign (F4b S3, R16: staff and the client's own users). The owner must be one of the client's active
 * users; null unassigns. Sending the owner it already has is always allowed, even one who could not be chosen now. One transaction:
 * the owner, an `assigned` event (data { from, to }), one audit row and the change feed. Assigning the owner it
 * already has changes nothing and writes one audit row marked noop (F4b §4.1). Status is never touched here.
 */
export async function assignLead(
  session: ResolvedSession,
  id: string,
  body: AssignLeadRequest,
): Promise<{ lead: ClientLeadRow }> {
  const { projectId, ownerId } = body;
  assertCan(session, 'lead.assign', projectId);

  return withProject(session, projectId, async (tx) => {
    const [current] = await tx
      .select({ ownerId: leads.ownerId })
      .from(leads)
      .where(and(eq(leads.id, id), eq(leads.projectId, projectId), eq(leads.isTest, false)))
      .for('update');
    if (!current) throw new AppError('NOT_FOUND');

    if (ownerId && ownerId !== current.ownerId) {
      const owners = await projectOwners(tx, projectId);
      if (!owners.some((o) => o.id === ownerId)) {
        throw new AppError('VALIDATION', {
          details: { issues: [{ path: 'ownerId', code: 'not_an_active_client_user' }] },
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
    if (!record) throw new AppError('NOT_FOUND');
    // One response shape for staff and client users: the strict client row, without the staff-only fields (R18).
    return { lead: toClientLead(record) };
  });
}
