import { sql } from 'drizzle-orm';
import type { MarkChatAsLeadResponse } from '../../contracts/inbox.ts';
import { markChatAsLeadResponse } from '../../contracts/inbox.ts';
import { AppError, reportError } from '../../lib/errors/index.ts';
import type { ResolvedSession } from '../../lib/http/route.ts';
import { emitChange, withSystem } from '../../lib/tenant/index.ts';
import { audit } from '../audit/index.ts';
import { actorOf } from '../auth/index.ts';
import { ingestLeadTx } from '../leads/index.ts';
import { leadEvents } from '../leads/schema.ts';
import { charge, rules } from './inbox/limit.ts';
import { findOpenLead, lockContact } from './record-message.ts';

// A WhatsApp chat is not a lead. A person turns it into one here ("Mark as lead" in the inbox): staff, or a user of this
// client. The route already checked `lead.mark` for this project, so the work runs as the system for this client (a
// client user's own role cannot write leads); the person who marked it is written to the timeline and the audit row.
//
// Idempotent: a second click, or two people at once, find the open lead and return it. The per-contact lock is the one
// every WhatsApp writer and `ingestLead` take, so they cannot both create one.

type ConversationRow = { contact_id: string; name: string | null; phone_e164: string | null };

export async function markChatAsLead(
  session: ResolvedSession,
  projectId: string,
  conversationId: string,
): Promise<MarkChatAsLeadResponse> {
  await charge(session.userId, rules.inboxRead, 'inbox-read');

  const outcome = await withSystem(projectId, async (tx) => {
    const found = await tx.execute<ConversationRow>(sql`
      select c.contact_id, ct.name, ct.phone_e164
      from wa_conversations c
      join contacts ct on ct.id = c.contact_id
      where c.id = ${conversationId}::uuid and c.project_id = ${projectId}::uuid`);
    const chat = found.rows[0];
    if (!chat?.phone_e164) throw new AppError('NOT_FOUND');

    await lockContact(tx, projectId, chat.phone_e164);
    const open = await findOpenLead(tx, projectId, chat.contact_id);
    if (open) return { leadId: open, created: false, afterCommit: async () => {} };

    const lead = await ingestLeadTx(tx, {
      projectId,
      source: 'whatsapp',
      phone: chat.phone_e164,
      name: chat.name ?? undefined,
      answers: {},
      receivedAt: new Date().toISOString(),
    });
    if (!lead.created) {
      // The contact lock makes this unreachable; never report a lead nobody just made as new.
      return { leadId: lead.leadId, created: false, afterCommit: lead.afterCommit };
    }
    const actor = actorOf(session);
    await tx.insert(leadEvents).values({
      projectId,
      leadId: lead.leadId,
      kind: 'marked_from_chat',
      data: { source: 'whatsapp' },
      actorKind: actor.kind,
      actorId: actor.id,
    });
    await audit(tx, {
      actor,
      action: 'lead.marked_from_chat',
      projectId,
      entity: 'lead',
      entityId: lead.leadId,
      meta: { source: 'whatsapp' },
    });
    await emitChange(tx, 'message', projectId, conversationId);
    return { leadId: lead.leadId, created: true, afterCommit: lead.afterCommit };
  });

  // The new-lead notifications and rules run after the commit; a failure never undoes the lead.
  await outcome.afterCommit().catch((err: unknown) =>
    reportError({
      source: 'api',
      fingerprint: 'markChatAsLead:notify',
      message: err instanceof Error ? `${err.name}: ${err.message}` : 'notify failed',
      context: { projectId },
    }),
  );
  return markChatAsLeadResponse.parse({ leadId: outcome.leadId, created: outcome.created });
}
