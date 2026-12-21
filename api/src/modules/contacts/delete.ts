import { and, eq, inArray, sql } from 'drizzle-orm';
import type { Source } from '../../contracts/common.ts';
import { source as sourceSchema } from '../../contracts/common.ts';
import { AppError } from '../../lib/errors/index.ts';
import type { ResolvedSession } from '../../lib/http/route.ts';
import { emitChange, type Tx, withTenant } from '../../lib/tenant/index.ts';
import { type Actor, audit } from '../audit/index.ts';
import { actorOf } from '../auth/index.ts';
import { assertCan } from '../leads/access.ts';
import { deletedLeadKeys, leadEvents, leads } from '../leads/schema.ts';
import { contacts } from './schema.ts';

/**
 * DELETE /contacts/:id (staff only). A hard delete of the person: their leads (with notes, tasks, timeline and unsent
 * conversions) and WhatsApp chats go with them through the foreign keys. Like a single lead delete, every
 * (source, external id) each of their leads held is written to `deleted_lead_keys` first, so a source that reads it
 * again is ignored instead of bringing the person back. One transaction and one audit row, none of it personal data.
 */
export async function deleteContact(
  session: ResolvedSession,
  id: string,
  projectId: string,
): Promise<{ ok: true }> {
  assertCan(session, 'contact.delete', projectId);
  return withTenant(session, async (tx) => {
    await deleteContactTx(tx, actorOf(session), id, projectId);
    return { ok: true as const };
  });
}

/**
 * The delete itself, inside the caller's transaction (R7: deleting a WhatsApp number removes the people who were only
 * reachable through it, in the same transaction). The caller has already checked `contact.delete`. Returns the number of
 * leads that went with the person. `quiet` skips this person's own audit row and change-feed row: the caller writes
 * one for the whole batch.
 */
export async function deleteContactTx(
  tx: Tx,
  actor: Actor,
  id: string,
  projectId: string,
  opts: { quiet?: boolean } = {},
): Promise<{ leads: number }> {
  const [contact] = await tx
    .select({ id: contacts.id, phoneE164: contacts.phoneE164, email: contacts.email })
    .from(contacts)
    .where(and(eq(contacts.id, id), eq(contacts.projectId, projectId)))
    .for('update');
  if (!contact) throw new AppError('NOT_FOUND');

  // The lock ingestLead takes for this person, so a lead arriving right now waits and is not left untombstoned.
  const contactKey = contact.phoneE164 ?? contact.email;
  if (contactKey) {
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${`contact:${projectId}:${contactKey}`}, 0))`,
    );
  }

  const theirLeads = await tx
    .select({ id: leads.id, source: leads.source, externalId: leads.externalId })
    .from(leads)
    .where(and(eq(leads.contactId, id), eq(leads.projectId, projectId)));

  const keys = new Map<string, { source: Source; externalId: string; leadId: string }>();
  const remember = (source: unknown, externalId: unknown, leadId: string) => {
    const parsed = sourceSchema.safeParse(source);
    if (!parsed.success || typeof externalId !== 'string' || !externalId) return;
    keys.set(`${parsed.data}:${externalId}`, { source: parsed.data, externalId, leadId });
  };
  for (const l of theirLeads) remember(l.source, l.externalId, l.id);

  if (theirLeads.length > 0) {
    const merged = await tx
      .select({ leadId: leadEvents.leadId, data: leadEvents.data })
      .from(leadEvents)
      .where(
        and(
          inArray(
            leadEvents.leadId,
            theirLeads.map((l) => l.id),
          ),
          eq(leadEvents.projectId, projectId),
          eq(leadEvents.kind, 'merged'),
        ),
      );
    for (const e of merged) remember(e.data.source, e.data.externalId, e.leadId);
  }

  if (keys.size > 0) {
    await tx
      .insert(deletedLeadKeys)
      .values(
        [...keys.values()].map((k) => ({
          projectId,
          source: k.source,
          externalId: k.externalId,
          leadId: k.leadId,
          contactId: id,
        })),
      )
      .onConflictDoNothing();
  }

  await tx.delete(contacts).where(and(eq(contacts.id, id), eq(contacts.projectId, projectId)));
  if (opts.quiet) return { leads: theirLeads.length };
  await audit(tx, {
    actor,
    projectId,
    entity: 'contact',
    entityId: id,
    action: 'contact.deleted',
    meta: { leads: theirLeads.length },
  });
  await emitChange(tx, 'lead', projectId, id);
  return { leads: theirLeads.length };
}
