import { type SQL, sql } from 'drizzle-orm';
import type { InboxChatsPage, InboxChatsQuery } from '../../../contracts/inbox.ts';
import { inboxChatsPage, inboxChatsQuery } from '../../../contracts/inbox.ts';
import { AppError } from '../../../lib/errors/index.ts';
import type { ResolvedSession } from '../../../lib/http/route.ts';
import { withTenant } from '../../../lib/tenant/index.ts';
import { type ChatDbRow, toInboxChat } from './chat-row.ts';
import { decodeCursor, encodeCursor } from './cursor.ts';
import { charge, rules } from './limit.ts';
import { searchConditions } from './search.ts';
import { baselineSql, markerJoin, starredSql, unreadFilterSql } from './unread.ts';

function isTimeout(err: unknown): boolean {
  const e = err as { code?: string; cause?: { code?: string } };
  return e.code === '57014' || e.cause?.code === '57014';
}

export async function listInboxChats(
  session: ResolvedSession,
  projectId: string,
  raw: InboxChatsQuery,
): Promise<InboxChatsPage> {
  const q = inboxChatsQuery.parse(raw);
  if (q.q) await charge(session.userId, rules.inboxSearch, 'inbox-search');
  else await charge(session.userId, rules.inboxPage, 'inbox-page');
  const cursor = q.cursor ? decodeCursor(q.cursor) : null;
  const filters: SQL[] = [
    sql`c.project_id = ${projectId}::uuid`,
    sql`c.last_message_at is not null`,
  ];
  if (q.numberId) filters.push(sql`c.number_id = ${q.numberId}::uuid`);
  if (q.tab === 'unread') filters.push(unreadFilterSql());
  // R9: Recent = a message in the last 7 days; Starred = the chats this user starred.
  if (q.tab === 'recent') filters.push(sql`c.last_message_at >= now() - interval '7 days'`);
  if (q.tab === 'starred') filters.push(starredSql(session.userId));
  if (cursor) {
    filters.push(sql`(c.last_message_at, c.id) < (${cursor.t}::timestamptz, ${cursor.id}::uuid)`);
  }
  if (q.q) filters.push(sql`ct.phone_e164 is not null`, searchConditions(q.q));
  else {
    filters.push(
      sql`exists (select 1 from contacts p where p.id = c.contact_id and p.phone_e164 is not null)`,
    );
  }
  const contactJoin = q.q ? sql`join contacts ct on ct.id = c.contact_id` : sql``;
  const textSearch = (q.q?.length ?? 0) >= 3;

  let rows: ChatDbRow[];
  try {
    rows = await withTenant({ userId: session.userId, role: session.role }, async (tx) => {
      const visible = await tx.execute<{ id: string }>(
        sql`select id from projects where id = ${projectId}::uuid`,
      );
      if (visible.rows.length === 0) throw new AppError('NOT_FOUND');
      if (textSearch) await tx.execute(sql`select set_config('statement_timeout', '2500ms', true)`);
      const res = await tx.execute<ChatDbRow>(sql`
        with page as (
          select c.id, c.number_id, c.contact_id, c.last_message_at, c.last_inbound_at, c.last_outbound_at,
                 n.label as number_label, n.health as number_health,
                 ${baselineSql()} as baseline,
                 ${starredSql(session.userId)} as starred,
                 to_char(c.last_message_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as last_at_us
          from wa_conversations c
          join wa_numbers n on n.id = c.number_id
          ${markerJoin(session.userId)}
          ${contactJoin}
          where ${sql.join(filters, sql` and `)}
          order by c.last_message_at desc, c.id desc
          limit ${q.limit + 1}::int
        )
        select page.id, page.number_id, page.number_label, page.contact_id, page.last_message_at,
               page.last_inbound_at, page.last_outbound_at, page.last_at_us, page.number_health,
               page.starred, ct.name, ct.phone_e164, lm.text as last_text, lm.type as last_type,
               ol.id as lead_id, ol.status as lead_status, u.n as unread_count
        from page
        join contacts ct on ct.id = page.contact_id
        left join lateral (
          select text, type from wa_messages m
          where m.conversation_id = page.id
          order by m.ts desc, m.id desc
          limit 1
        ) lm on true
        left join lateral (
          select l.id, l.status from leads l
          where l.contact_id = page.contact_id and l.is_test = false and l.status <> 'not_qualified'
          order by l.created_at desc, l.id desc
          limit 1
        ) ol on true
        left join lateral (
          select count(*)::int as n from wa_messages m
          where m.conversation_id = page.id and m.direction = 'in' and m.ts > page.baseline
        ) u on true
        order by page.last_message_at desc, page.id desc`);
      return res.rows;
    });
  } catch (e) {
    if (e instanceof AppError) throw e;
    if (isTimeout(e)) {
      throw new AppError('VALIDATION', {
        details: { issues: [{ path: 'q', code: 'search_too_broad' }] },
      });
    }
    throw e;
  }

  const more = rows.length > q.limit;
  const page = more ? rows.slice(0, q.limit) : rows;
  const chats = page.filter((row) => row.phone_e164).map(toInboxChat);
  const tail = page.at(-1);
  return inboxChatsPage.parse({
    chats,
    nextCursor: more && tail ? encodeCursor({ t: tail.last_at_us, id: tail.id }) : null,
  });
}
