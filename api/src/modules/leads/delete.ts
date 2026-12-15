import { and, eq, sql } from 'drizzle-orm';
import type { Source } from '../../contracts/common.ts';
import { source as sourceSchema } from '../../contracts/common.ts';
import { AppError } from '../../lib/errors/index.ts';
import type { ResolvedSession } from '../../lib/http/route.ts';
import { emitChange, withTenant } from '../../lib/tenant/index.ts';
import { audit } from '../audit/index.ts';
import { actorOf } from '../auth/index.ts';
import { assertCan } from './access.ts';
import { deletedLeadKeys, leadEvents, leads } from './schema.ts';

/**
 * DELETE /leads/:id (L7, staff only). A hard delete: the timeline, notes, tasks and unsent conversions go with the
 * lead (their foreign keys cascade); the contact, its chats and its other leads stay. Before the delete, every
 * (source, external id) the lead held, its own and each submission merged into it, is written to `deleted_lead_keys`,
 * so a source that reads it again (a poll's overlap, a provider's retry) is ignored by ingestLead instead of bringing it
 * back. It cannot stop a CSV file uploaded again: those ids carry the upload's own id, so a new upload has new keys.
 * The keys are kept for good (one small row each; accepted, not pruned). One transaction and one audit row, none of it
 * personal data.
 */
export async function deleteLead(
  session: ResolvedSession,
  id: string,
  projectId: string,
): Promise<{ ok: true }> {
  assertCan(session, 'lead.delete', projectId);

  return withTenant(session, async (tx) => {
    const [lead] = await tx
      .select({
        contactId: leads.contactId,
        source: leads.source,
        externalId: leads.externalId,
        status: leads.status,
        ownerId: leads.ownerId,
      })
      .from(leads)
      .where(and(eq(leads.id, id), eq(leads.projectId, projectId), eq(leads.isTest, false)))
      .for('update');
    if (!lead) throw new AppError('NOT_FOUND');

    const merged = await tx
      .select({ data: leadEvents.data })
      .from(leadEvents)
      .where(
        and(
          eq(leadEvents.leadId, id),
          eq(leadEvents.projectId, projectId),
          sql`${leadEvents.kind} = 'merged'`,
        ),
      );

    const keys = new Map<string, { source: Source; externalId: string }>();
    const remember = (source: unknown, externalId: unknown) => {
      const parsed = sourceSchema.safeParse(source);
      if (!parsed.success || typeof externalId !== 'string' || !externalId) return;
      keys.set(`${parsed.data}:${externalId}`, { source: parsed.data, externalId });
    };
    remember(lead.source, lead.externalId);
    for (const e of merged) remember(e.data.source, e.data.externalId);

    if (keys.size > 0) {
      await tx
        .insert(deletedLeadKeys)
        .values(
          [...keys.values()].map((k) => ({
            projectId,
            source: k.source,
            externalId: k.externalId,
            leadId: id,
            contactId: lead.contactId,
          })),
        )
        .onConflictDoNothing();
    }

    await tx.delete(leads).where(and(eq(leads.id, id), eq(leads.projectId, projectId)));
    await audit(tx, {
      actor: actorOf(session),
      projectId,
      entity: 'lead',
      entityId: id,
      action: 'lead.deleted',
      meta: { source: lead.source, status: lead.status, hadOwner: lead.ownerId !== null },
    });
    await emitChange(tx, 'lead', projectId, id);
    return { ok: true as const };
  });
}
