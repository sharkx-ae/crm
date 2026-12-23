import { type SQL, sql } from 'drizzle-orm';
import type { InboxThreadPage } from '../../../contracts/inbox.ts';
import { inboxMessagesQuery, inboxThreadPage } from '../../../contracts/inbox.ts';
import type { WaChatMessage } from '../../../contracts/whatsapp.ts';
import { waChatMessage } from '../../../contracts/whatsapp.ts';
import { AppError } from '../../../lib/errors/index.ts';
import type { ResolvedSession } from '../../../lib/http/route.ts';
import { withTenant } from '../../../lib/tenant/index.ts';
import { type ChatDbRow, toInboxChat } from './chat-row.ts';
import { decodeCursor, encodeCursor } from './cursor.ts';
import { charge, rules } from './limit.ts';
import { baselineSql, markerJoin, starredSql } from './unread.ts';

type MessageDbRow = {
  id: string;
  direction: WaChatMessage['direction'];
  origin: WaChatMessage['origin'];
  type: WaChatMessage['type'];
  text: string | null;
  ts: Date | string;
  ts_us: string;
  media_status: 'pending' | 'ready' | 'failed' | null;
  media_mime: string | null;
  media_size: number | null;
  media_name: string | null;
  status: WaChatMessage['status'];
  error_code: string | null;
};

function isoOf(value: Date | string): string {
  const d = value instanceof Date ? value : new Date(value);
  return d.toISOString();
}

function toMessage(row: MessageDbRow): WaChatMessage {
  return waChatMessage.parse({
    id: row.id,
    direction: row.direction,
    origin: row.origin,
    type: row.type,
    text: row.text,
    ts: isoOf(row.ts),
    // R7/R15: only the state and the file's name, size and type; the bytes are never part of a thread page.
    media: row.media_status,
    file: row.media_status
      ? { name: row.media_name, size: row.media_size ?? 0, mime: row.media_mime ?? '' }
      : null,
    // R8: delivery state of a staff reply; null on every other message.
    status: row.origin === 'crm' ? (row.status ?? 'sent') : null,
    failure: row.origin === 'crm' && row.status === 'failed' ? (row.error_code ?? 'unknown') : null,
  });
}

export async function getInboxThread(
  session: ResolvedSession,
  projectId: string,
  conversationId: string,
  raw: { before?: string; limit?: number },
): Promise<InboxThreadPage> {
  const q = inboxMessagesQuery.parse(raw);
  await charge(session.userId, rules.inboxPage, 'inbox-page');
  const cursor = q.before ? decodeCursor(q.before) : null;
  const messageFilters: SQL[] = [sql`m.conversation_id = ${conversationId}::uuid`];
  if (cursor) {
    messageFilters.push(sql`(m.ts, m.id) < (${cursor.t}::timestamptz, ${cursor.id}::uuid)`);
  }

  const loaded = await withTenant({ userId: session.userId, role: session.role }, async (tx) => {
    const visible = await tx.execute<{ id: string }>(
      sql`select id from projects where id = ${projectId}::uuid`,
    );
    if (visible.rows.length === 0) throw new AppError('NOT_FOUND');
    const header = await tx.execute<ChatDbRow>(sql`
      select c.id, c.number_id, n.label as number_label, c.contact_id, c.last_message_at,
             c.last_inbound_at, c.last_outbound_at,
             to_char(c.last_message_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as last_at_us,
             n.health as number_health, ct.name, ct.phone_e164,
             lm.text as last_text, lm.type as last_type,
             ol.id as lead_id, ol.status as lead_status, u.n as unread_count,
             ${starredSql(session.userId)} as starred
      from wa_conversations c
      join wa_numbers n on n.id = c.number_id
      join contacts ct on ct.id = c.contact_id
      ${markerJoin(session.userId)}
      left join lateral (
        select text, type from wa_messages m
        where m.conversation_id = c.id
        order by m.ts desc, m.id desc
        limit 1
      ) lm on true
      left join lateral (
        select l.id, l.status from leads l
        where l.contact_id = c.contact_id and l.is_test = false and l.status <> 'not_qualified'
        order by l.created_at desc, l.id desc
        limit 1
      ) ol on true
      left join lateral (
        select count(*)::int as n from wa_messages m
        where m.conversation_id = c.id and m.direction = 'in' and m.ts > ${baselineSql()}
      ) u on true
      where c.id = ${conversationId}::uuid
        and c.project_id = ${projectId}::uuid
        and c.last_message_at is not null
        and ct.phone_e164 is not null`);
    const row = header.rows[0];
    if (!row) throw new AppError('NOT_FOUND');
    const msgs = await tx.execute<MessageDbRow>(sql`
      select m.id, m.direction, m.origin, m.type, m.text, m.ts,
             to_char(m.ts at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as ts_us,
             wm.status as media_status, wm.mime as media_mime, wm.size as media_size,
             wm.file_name as media_name, m.status, m.error_code
      from wa_messages m
      left join wa_media wm on wm.message_id = m.id
      where ${sql.join(messageFilters, sql` and `)}
      order by m.ts desc, m.id desc
      limit ${q.limit + 1}::int`);
    return { row, msgs: msgs.rows };
  });

  const more = loaded.msgs.length > q.limit;
  const page = more ? loaded.msgs.slice(0, q.limit) : loaded.msgs;
  const tail = page.at(-1);
  return inboxThreadPage.parse({
    chat: toInboxChat(loaded.row),
    messages: page.map(toMessage),
    nextCursor: more && tail ? encodeCursor({ t: tail.ts_us, id: tail.id }) : null,
  });
}
