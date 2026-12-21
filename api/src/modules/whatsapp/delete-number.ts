import { and, count, eq, sql } from 'drizzle-orm';
import type { WaNumberDeleteCounts } from '../../contracts/whatsapp.ts';
import { AppError } from '../../lib/errors/index.ts';
import type { ResolvedSession } from '../../lib/http/route.ts';
import { emitChange, type Tx, withSystem } from '../../lib/tenant/index.ts';
import { audit } from '../audit/index.ts';
import { actorOf } from '../auth/actor.ts';
import { deleteContactTx } from '../contacts/index.ts';
import type { AdapterLog } from '../integrations/_shared/adapter.ts';
import type { ConnectConfig } from '../integrations/connect/config.ts';
import { assertCan } from '../leads/access.ts';
import { waConversations, waMedia, waMessages, waNumbers } from './schema.ts';
import { disconnectNumberTx, unsubscribeAfterDisconnect } from './service.ts';

// R7 S2: delete a WhatsApp number with its chats, messages, photos and the people who were only reachable through it.
// One transaction as the system role for this client; the audit row has ids and counts, never a phone number or text.
// Staff only (super admin, manager): the people go through the same logic as `deleteContact`, which is staff only.

/** Delete is Disconnect plus removing people, so it needs both permissions. A client user gets 403. */
function assertMayDelete(session: ResolvedSession, projectId: string): void {
  assertCan(session, 'integration.manage', projectId);
  assertCan(session, 'contact.delete', projectId);
}

/**
 * What deleting the number removes. A contact goes only when every one of their chats is on this number (D7): one who also
 * chats on another number of the client stays, and only this number's chat goes with the number.
 */
export async function numberFootprint(
  tx: Tx,
  projectId: string,
  numberId: string,
): Promise<{ counts: WaNumberDeleteCounts; contactIds: string[] }> {
  const [chats] = await tx
    .select({ n: count() })
    .from(waConversations)
    .where(and(eq(waConversations.projectId, projectId), eq(waConversations.numberId, numberId)));
  const [messages] = await tx
    .select({ n: count() })
    .from(waMessages)
    .innerJoin(waConversations, eq(waConversations.id, waMessages.conversationId))
    .where(and(eq(waConversations.projectId, projectId), eq(waConversations.numberId, numberId)));
  // Photos that are stored (ready); a pending or failed row holds no picture.
  const [photos] = await tx
    .select({ n: count() })
    .from(waMedia)
    .innerJoin(waMessages, eq(waMessages.id, waMedia.messageId))
    .innerJoin(waConversations, eq(waConversations.id, waMessages.conversationId))
    .where(
      and(
        eq(waConversations.projectId, projectId),
        eq(waConversations.numberId, numberId),
        eq(waMedia.status, 'ready'),
      ),
    );
  const only = await tx.execute<{ contact_id: string }>(sql`
    select c.contact_id from wa_conversations c
    where c.project_id = ${projectId} and c.number_id = ${numberId}
      and not exists (
        select 1 from wa_conversations o
        where o.project_id = c.project_id and o.contact_id = c.contact_id and o.number_id <> c.number_id
      )
    order by c.contact_id`);
  const contactIds = only.rows.map((r) => r.contact_id);
  return {
    counts: {
      chats: chats?.n ?? 0,
      messages: messages?.n ?? 0,
      photos: photos?.n ?? 0,
      contacts: contactIds.length,
    },
    contactIds,
  };
}

/** The counts the confirmation shows. Read-only; same permission as the delete itself. */
export async function previewNumberDelete(
  session: ResolvedSession,
  projectId: string,
  numberId: string,
): Promise<WaNumberDeleteCounts> {
  assertMayDelete(session, projectId);
  return withSystem(projectId, async (tx) => {
    const [number] = await tx
      .select({ id: waNumbers.id })
      .from(waNumbers)
      .where(and(eq(waNumbers.projectId, projectId), eq(waNumbers.id, numberId)))
      .limit(1);
    if (!number) throw new AppError('NOT_FOUND');
    return (await numberFootprint(tx, projectId, numberId)).counts;
  });
}

export async function deleteWhatsAppNumber(
  session: ResolvedSession,
  projectId: string,
  numberId: string,
  cfg: ConnectConfig,
  log: AdapterLog,
): Promise<WaNumberDeleteCounts> {
  assertMayDelete(session, projectId);
  const actor = actorOf(session);

  const done = await withSystem(projectId, async (tx) => {
    // 1. The Disconnect steps (D6). They lock the number row, so a message being recorded for it waits here, and one that
    //    arrives later finds the number gone (skipped by the worker); no chat or contact is recreated behind us.
    const pending = await disconnectNumberTx(tx, session, projectId, numberId, cfg, {
      audit: false,
    });
    if (pending.missing) throw new AppError('NOT_FOUND');

    // 2. Counted after the lock, so the response is exactly what this transaction removes.
    const { counts, contactIds } = await numberFootprint(tx, projectId, numberId);

    // 3. The people who were only here, with their leads and tombstones (D7). Their own audit rows are skipped: Delete
    //    writes one row for the whole action (D8).
    for (const id of contactIds) await deleteContactTx(tx, actor, id, projectId, { quiet: true });

    // 4. The number. Chats, messages and photos go with it through the foreign keys.
    await tx
      .delete(waNumbers)
      .where(and(eq(waNumbers.id, numberId), eq(waNumbers.projectId, projectId)));

    await audit(tx, {
      actor,
      projectId,
      entity: 'wa_number',
      entityId: numberId,
      action: 'wa_number.deleted',
      meta: { ...counts },
    });
    await emitChange(tx, 'message', projectId, numberId); // the inbox drops the number's chats
    if (contactIds.length > 0) await emitChange(tx, 'lead', projectId, numberId);
    return { pending, counts };
  });

  // After the commit. A failure here is logged by code and the data stays deleted.
  await unsubscribeAfterDisconnect(done.pending, cfg, log, 'whatsapp.delete');
  return done.counts;
}
