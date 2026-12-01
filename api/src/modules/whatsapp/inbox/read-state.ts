import { sql } from 'drizzle-orm';
import type { MarkChatReadRequest, MarkChatReadResponse } from '../../../contracts/inbox.ts';
import { markChatReadRequest, markChatReadResponse } from '../../../contracts/inbox.ts';
import { AppError } from '../../../lib/errors/index.ts';
import type { ResolvedSession } from '../../../lib/http/route.ts';
import { withTenant } from '../../../lib/tenant/index.ts';
import { charge, rules } from './limit.ts';

// Per-user UI state. No audit row: a chat open is not a business change (plan Q1).

function isoOf(value: Date | string): string {
  const d = value instanceof Date ? value : new Date(value);
  return d.toISOString();
}

export async function markChatRead(
  session: ResolvedSession,
  projectId: string,
  conversationId: string,
  raw: MarkChatReadRequest,
): Promise<MarkChatReadResponse> {
  const body = markChatReadRequest.parse(raw);
  await charge(session.userId, rules.inboxRead, 'inbox-read');
  const stored = await withTenant({ userId: session.userId, role: session.role }, async (tx) => {
    const visible = await tx.execute<{ id: string }>(
      sql`select id from projects where id = ${projectId}::uuid`,
    );
    if (visible.rows.length === 0) throw new AppError('NOT_FOUND');
    const conv = await tx.execute<{ last_message_at: Date | string | null }>(sql`
      select last_message_at from wa_conversations
      where id = ${conversationId}::uuid and project_id = ${projectId}::uuid`);
    const last = conv.rows[0]?.last_message_at;
    if (!last) throw new AppError('NOT_FOUND');
    const res = await tx.execute<{ last_read_at: Date | string }>(sql`
      insert into wa_conversation_reads (project_id, conversation_id, user_id, last_read_at)
      values (
        ${projectId}::uuid,
        ${conversationId}::uuid,
        ${session.userId}::uuid,
        least(${body.readUpTo}::timestamptz, ${last}::timestamptz)
      )
      on conflict (conversation_id, user_id)
      do update set
        last_read_at = greatest(wa_conversation_reads.last_read_at, excluded.last_read_at),
        updated_at = now()
      returning last_read_at`);
    const value = res.rows[0]?.last_read_at;
    if (!value) throw new AppError('NOT_FOUND');
    return value;
  });
  return markChatReadResponse.parse({ readUpTo: isoOf(stored) });
}
