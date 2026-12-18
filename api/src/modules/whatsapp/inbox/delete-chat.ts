import { and, count, eq } from 'drizzle-orm';
import type { DeleteChatResponse } from '../../../contracts/inbox.ts';
import { deleteChatResponse } from '../../../contracts/inbox.ts';
import { AppError } from '../../../lib/errors/index.ts';
import type { ResolvedSession } from '../../../lib/http/route.ts';
import { emitChange, withSystem } from '../../../lib/tenant/index.ts';
import { audit } from '../../audit/index.ts';
import { actorOf } from '../../auth/actor.ts';
import { assertCan } from '../../leads/access.ts';
import { waConversations, waMedia, waMessages } from '../schema.ts';
import { charge, rules } from './limit.ts';

// R9: delete one WhatsApp chat: its messages, photos, read markers and stars (foreign keys). The contact and their leads
// stay: a person can have leads from other sources, and removing people is a separate action (delete contact). A new
// message from the same customer starts the chat again. Staff only. One audit row with ids and counts, no text.

export async function deleteChat(
  session: ResolvedSession,
  projectId: string,
  conversationId: string,
): Promise<DeleteChatResponse> {
  assertCan(session, 'contact.delete', projectId);
  await charge(session.userId, rules.inboxRead, 'inbox-read');
  const actor = actorOf(session);

  const counts = await withSystem(projectId, async (tx) => {
    const [chat] = await tx
      .select({ id: waConversations.id })
      .from(waConversations)
      .where(and(eq(waConversations.id, conversationId), eq(waConversations.projectId, projectId)))
      .limit(1);
    if (!chat) throw new AppError('NOT_FOUND');
    const [messages] = await tx
      .select({ n: count() })
      .from(waMessages)
      .where(eq(waMessages.conversationId, conversationId));
    const [photos] = await tx
      .select({ n: count() })
      .from(waMedia)
      .innerJoin(waMessages, eq(waMessages.id, waMedia.messageId))
      .where(and(eq(waMessages.conversationId, conversationId), eq(waMedia.status, 'ready')));
    await tx
      .delete(waConversations)
      .where(and(eq(waConversations.id, conversationId), eq(waConversations.projectId, projectId)));
    const result = { messages: messages?.n ?? 0, photos: photos?.n ?? 0 };
    await audit(tx, {
      actor,
      projectId,
      entity: 'wa_chat',
      entityId: conversationId,
      action: 'wa_chat.deleted',
      meta: { ...result },
    });
    await emitChange(tx, 'message', projectId, conversationId);
    return result;
  });
  return deleteChatResponse.parse({ deleted: true, ...counts });
}
