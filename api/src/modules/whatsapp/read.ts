import { type SQL, sql } from 'drizzle-orm';
import { z } from 'zod';
import { healthState, leadStatus, msgType } from '../../contracts/common.ts';
import {
  type WaChatMessage,
  type WaChatsPage,
  type WaNumber,
  type WaThreadPage,
  waChatsPage,
  waThreadPage,
} from '../../contracts/whatsapp.ts';
import { AppError } from '../../lib/errors/index.ts';
import type { ResolvedSession } from '../../lib/http/route.ts';
import { withTenant } from '../../lib/tenant/index.ts';
import { listWaNumbers } from './service.ts';

// F3b inbox reads (plan §11). No routes: F3c calls these. Client-safe on purpose — the shapes are strict, so an
// owner, a stage, notes, a wamid or a WABA id cannot ride along. A history-only chat has no lead. Runs as the
// caller, so a client only sees its own project.

const CURSOR = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type ChatListQuery = {
  numberId?: string;
  search?: string;
  unreadOnly?: boolean;
  cursor?: string;
  limit: number;
};

export type ThreadQuery = { before?: string; limit: number };

const chatQuery = z.object({
  numberId: z.uuid().optional(),
  search: z.string().max(200).optional(),
  unreadOnly: z.boolean().optional(),
  cursor: z.string().max(512).optional(),
  limit: z.number().int().min(1).max(100),
});

const threadQuery = z.object({
  before: z.string().max(512).optional(),
  limit: z.number().int().min(1).max(100),
});

type Cursor = { at: string | null; id: string };

const encodeCursor = (at: string | null, id: string) =>
  Buffer.from(JSON.stringify([at, id])).toString('base64url');

/** `at` is null for a row whose last message time is null (those sort last). */
function decodeCursor(raw: string, allowNullAt: boolean): Cursor {
  try {
    const parsed: unknown = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
    if (Array.isArray(parsed) && parsed.length === 2 && typeof parsed[1] === 'string') {
      const at = parsed[0];
      const id = parsed[1];
      const atOk = at === null ? allowNullAt : typeof at === 'string' && CURSOR.test(at);
      if (atOk && UUID.test(id)) return { at: at as string | null, id };
    }
  } catch {
    // same error as a malformed cursor
  }
  throw new AppError('VALIDATION', { details: { issues: [{ path: 'cursor', code: 'invalid' }] } });
}

function parseIn<T>(schema: z.ZodType<T>, value: unknown): T {
  const res = schema.safeParse(value);
  if (!res.success) throw new AppError('VALIDATION');
  return res.data;
}

function jsonOf(value: unknown): Record<string, unknown> | null {
  if (value == null) return null;
  const raw = typeof value === 'string' ? (JSON.parse(value) as unknown) : value;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  return raw as Record<string, unknown>;
}

function isoOf(value: Date | string | null): string | null {
  if (value == null) return null;
  const d = value instanceof Date ? value : new Date(value);
  return d.toISOString();
}

const likeEsc = (s: string) => s.replace(/[\\%_]/g, (ch) => `\\${ch}`);

type ChatRow = {
  conversation_id: string;
  number_id: string;
  number_label: string | null;
  contact_id: string;
  contact_name: string | null;
  contact_phone: string;
  last_message_at: Date | string | null;
  last_inbound_at: Date | string | null;
  last_outbound_at: Date | string | null;
  last_at_text: string | null;
  number_health: string;
  last_message: unknown;
  lead: unknown;
};

/** Newest last-message first. A tie breaks on id, and a null time sorts after every timestamp. */
function olderThan(cursor: Cursor): SQL {
  if (cursor.at === null) {
    return sql`c.last_message_at is null and c.id < ${cursor.id}::uuid`;
  }
  return sql`(
    c.last_message_at < ${cursor.at}::timestamptz
    or (c.last_message_at = ${cursor.at}::timestamptz and c.id < ${cursor.id}::uuid)
    or c.last_message_at is null
  )`;
}

/**
 * One page of chats for the inbox. `lead` is the contact's open lead (not "not qualified", not a test), else null.
 * Search matches the contact name or the start of the phone. Unread: no outbound yet, or a newer inbound.
 */
export async function listChats(
  session: ResolvedSession,
  projectId: string,
  raw: ChatListQuery,
): Promise<WaChatsPage> {
  const q = parseIn(chatQuery, { ...raw, numberId: raw.numberId, search: raw.search });
  const project = parseIn(z.uuid(), projectId);
  const cursor = q.cursor ? decodeCursor(q.cursor, true) : null;
  const term = q.search?.trim();

  const filters: SQL[] = [sql`c.project_id = ${project}::uuid`];
  if (q.numberId) filters.push(sql`c.number_id = ${q.numberId}::uuid`);
  if (q.unreadOnly) {
    filters.push(sql`(c.last_outbound_at is null or c.last_inbound_at > c.last_outbound_at)`);
  }
  if (term) {
    const pattern = `%${likeEsc(term)}%`;
    const prefix = `${likeEsc(term)}%`;
    filters.push(
      sql`(p.name ilike ${pattern} escape '\\' or p.phone_e164 like ${prefix} escape '\\')`,
    );
  }
  if (cursor) filters.push(olderThan(cursor));

  const rows = await withTenant({ userId: session.userId, role: session.role }, async (tx) => {
    const visible = await tx.execute<{ id: string }>(
      sql`select id from projects where id = ${project}::uuid`,
    );
    if (visible.rows.length === 0) throw new AppError('NOT_FOUND');
    const res = await tx.execute<ChatRow>(sql`
      select c.id as conversation_id, c.number_id, n.label as number_label, c.contact_id,
             p.name as contact_name, p.phone_e164 as contact_phone,
             c.last_message_at, c.last_inbound_at, c.last_outbound_at,
             to_char(c.last_message_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as last_at_text,
             n.health as number_health,
             (select json_build_object('type', m.type, 'text', m.text)
                from wa_messages m where m.conversation_id = c.id
                order by m.ts desc, m.id desc limit 1) as last_message,
             (select json_build_object('id', l.id, 'status', l.status)
                from leads l
                where l.contact_id = c.contact_id and l.project_id = c.project_id
                  and l.status <> 'not_qualified' and l.is_test = false
                order by l.created_at desc limit 1) as lead
        from wa_conversations c
        join contacts p on p.id = c.contact_id
        join wa_numbers n on n.id = c.number_id
       where ${sql.join(filters, sql` and `)}
       order by c.last_message_at desc nulls last, c.id desc
       limit ${q.limit + 1}::int`);
    return res.rows;
  });

  const more = rows.length > q.limit;
  const page = more ? rows.slice(0, q.limit) : rows;
  const chats = page.map((row) => {
    const last = jsonOf(row.last_message);
    const lastType = msgType.parse(typeof last?.type === 'string' ? last.type : 'other');
    const lastText = typeof last?.text === 'string' ? last.text : null;
    const leadRaw = jsonOf(row.lead);
    const lead = leadRaw
      ? { id: z.uuid().parse(leadRaw.id), status: leadStatus.parse(leadRaw.status) }
      : null;
    return {
      conversationId: row.conversation_id,
      numberId: row.number_id,
      numberLabel: row.number_label,
      contactId: row.contact_id,
      contactName: row.contact_name,
      contactPhone: row.contact_phone,
      lastMessageAt: isoOf(row.last_message_at),
      lastInboundAt: isoOf(row.last_inbound_at),
      lastOutboundAt: isoOf(row.last_outbound_at),
      lastPreview: lastType === 'text' ? lastText : null,
      lastType,
      lead,
      numberHealth: healthState.parse(row.number_health),
    };
  });
  const tail = page.at(-1);
  return waChatsPage.parse({
    chats,
    nextCursor: more && tail ? encodeCursor(tail.last_at_text, tail.conversation_id) : null,
  });
}

type MsgRow = {
  id: string;
  direction: WaChatMessage['direction'];
  origin: WaChatMessage['origin'];
  type: WaChatMessage['type'];
  text: string | null;
  ts: Date | string;
  ts_text: string;
};

/** One page of a thread, newest first. A conversation this caller cannot see is a 404. */
export async function getThread(
  session: ResolvedSession,
  conversationId: string,
  raw: ThreadQuery,
): Promise<WaThreadPage> {
  const q = parseIn(threadQuery, raw);
  const id = parseIn(z.uuid(), conversationId);
  const before = q.before ? decodeCursor(q.before, false) : null;
  if (before && before.at === null) {
    throw new AppError('VALIDATION', {
      details: { issues: [{ path: 'cursor', code: 'invalid' }] },
    });
  }

  const rows = await withTenant({ userId: session.userId, role: session.role }, async (tx) => {
    const found = await tx.execute<{ id: string }>(
      sql`select id from wa_conversations where id = ${id}::uuid`,
    );
    if (found.rows.length === 0) throw new AppError('NOT_FOUND');
    const older = before
      ? sql`and (m.ts < ${before.at}::timestamptz or (m.ts = ${before.at}::timestamptz and m.id < ${before.id}::uuid))`
      : sql``;
    const res = await tx.execute<MsgRow>(sql`
      select m.id, m.direction, m.origin, m.type, m.text, m.ts,
             to_char(m.ts at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as ts_text
        from wa_messages m
       where m.conversation_id = ${id}::uuid
         ${older}
       order by m.ts desc, m.id desc
       limit ${q.limit + 1}::int`);
    return res.rows;
  });

  const more = rows.length > q.limit;
  const page = more ? rows.slice(0, q.limit) : rows;
  const tail = page.at(-1);
  return waThreadPage.parse({
    messages: page.map((row) => ({
      id: row.id,
      direction: row.direction,
      origin: row.origin,
      type: row.type,
      text: row.text,
      ts: isoOf(row.ts) ?? '',
    })),
    nextCursor: more && tail ? encodeCursor(tail.ts_text, tail.id) : null,
  });
}

/** Numbers with health, for the inbox filter. Same shape as the hub list; Meta is not called. */
export async function listNumbersWithHealth(
  session: ResolvedSession,
  projectId: string,
): Promise<WaNumber[]> {
  const { numbers } = await listWaNumbers(session, projectId, { meta: null, ring: null });
  return numbers;
}
