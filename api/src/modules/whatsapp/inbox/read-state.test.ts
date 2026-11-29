import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { inboxDb, seedInboxChat, seedInboxProject } from '../../../../tests/helpers/inbox-seed.ts';
import { getPool } from '../../../db/index.ts';
import { AppError } from '../../../lib/errors/index.ts';
import type { ResolvedSession } from '../../../lib/http/route.ts';
import { listInboxChats } from './list.ts';
import { markChatRead } from './read-state.ts';

const db = inboxDb();
const at = (iso: string) => new Date(iso);
const T1 = at('2026-06-01T12:00:00.000Z');
const T0 = at('2026-06-01T11:00:00.000Z');
const T2 = at('2026-06-01T13:00:00.000Z');

function asUser(
  userId: string,
  role: 'manager' | 'client',
  projectIds: string[] = [],
): ResolvedSession {
  return {
    userId,
    role,
    projectIds,
    locale: 'en',
    stage: 'active',
    sessionId: userId,
    name: 'User',
    email: 'user@test.local',
  };
}

describe('mark chat read', () => {
  let projectId = '';
  let userId = '';
  let numberId = '';
  let otherProject = '';
  let otherUser = '';
  let otherConversation = '';

  beforeAll(async () => {
    await db.connect();
    const world = await seedInboxProject(db, { onboardedAt: at('2026-01-01T00:00:00Z') });
    projectId = world.projectId;
    userId = world.userId;
    numberId = world.numberId;
    const other = await seedInboxProject(db);
    otherProject = other.projectId;
    otherUser = other.userId;
    const foreign = await seedInboxChat(db, other.projectId, other.numberId, {
      messages: [{ direction: 'in', origin: 'customer', type: 'text', text: 'other', ts: T1 }],
    });
    otherConversation = foreign.conversationId;
  });

  afterAll(async () => {
    for (const id of [projectId, otherProject]) {
      if (id) await db.query(`delete from projects where id = $1`, [id]);
    }
    for (const id of [userId, otherUser]) {
      if (id) await db.query(`delete from users where id = $1`, [id]);
    }
    await db.end();
    await getPool().end();
  });

  it('writes one marker, ignores a repeat, and never moves backward', async () => {
    const chat = await seedInboxChat(db, projectId, numberId, {
      messages: [
        { direction: 'in', origin: 'customer', type: 'text', text: 'a', ts: T0 },
        { direction: 'in', origin: 'customer', type: 'text', text: 'b', ts: T1 },
      ],
    });
    const session = asUser(userId, 'manager');
    const first = await markChatRead(session, projectId, chat.conversationId, {
      readUpTo: T1.toISOString(),
    });
    const second = await markChatRead(session, projectId, chat.conversationId, {
      readUpTo: T1.toISOString(),
    });
    const older = await markChatRead(session, projectId, chat.conversationId, {
      readUpTo: T0.toISOString(),
    });
    expect(second.readUpTo).toBe(first.readUpTo);
    expect(older.readUpTo).toBe(first.readUpTo);
    const rows = await db.query<{ n: string }>(
      `select count(*)::text as n from wa_conversation_reads where conversation_id = $1 and user_id = $2`,
      [chat.conversationId, userId],
    );
    expect(rows.rows[0]?.n).toBe('1');
    const audit = await db.query<{ n: string }>(
      `select count(*)::text as n from audit_log where project_id = $1`,
      [projectId],
    );
    expect(audit.rows[0]?.n).toBe('0');
  });

  it('clamps a future readUpTo to the last message and leaves a later arrival unread', async () => {
    const chat = await seedInboxChat(db, projectId, numberId, {
      messages: [{ direction: 'in', origin: 'customer', type: 'text', text: 'now', ts: T1 }],
    });
    const session = asUser(userId, 'manager');
    const marked = await markChatRead(session, projectId, chat.conversationId, {
      readUpTo: '2099-01-01T00:00:00.000Z',
    });
    expect(new Date(marked.readUpTo).getTime()).toBe(T1.getTime());
    const lateId = randomUUID();
    await db.query(
      `insert into wa_messages
         (id, project_id, conversation_id, wa_message_id, direction, origin, type, text, ts)
       values ($1, $2, $3, $4, 'in', 'customer', 'text', 'late', $5)`,
      [lateId, projectId, chat.conversationId, `wamid.${lateId}`, T2],
    );
    await db.query(
      `update wa_conversations
       set last_message_at = $2, last_inbound_at = $2
       where id = $1`,
      [chat.conversationId, T2],
    );
    const page = await listInboxChats(session, projectId, { tab: 'all', limit: 50 });
    const row = page.chats.find((c) => c.conversationId === chat.conversationId);
    expect(row?.unreadCount).toBe(1);
  });

  it('keeps two users independent, and a client marker does not clear staff unread', async () => {
    const chat = await seedInboxChat(db, projectId, numberId, {
      messages: [{ direction: 'in', origin: 'customer', type: 'text', text: 'shared', ts: T1 }],
    });
    const otherStaff = randomUUID();
    const clientId = randomUUID();
    await db.query(
      `insert into users (id, email, name, role, status) values
         ($1, $2, 'Other', 'manager', 'active'),
         ($3, $4, 'Client', 'client', 'active')`,
      [
        otherStaff,
        `read-staff-${otherStaff.slice(0, 8)}@test.local`,
        clientId,
        `read-client-${clientId.slice(0, 8)}@test.local`,
      ],
    );
    await db.query(`insert into project_members (project_id, user_id) values ($1, $2)`, [
      projectId,
      clientId,
    ]);
    const staff = asUser(userId, 'manager');
    const mate = asUser(otherStaff, 'manager');
    const client = asUser(clientId, 'client', [projectId]);
    await markChatRead(mate, projectId, chat.conversationId, { readUpTo: T0.toISOString() });
    await markChatRead(client, projectId, chat.conversationId, { readUpTo: T1.toISOString() });
    const staffPage = await listInboxChats(staff, projectId, { tab: 'all', limit: 50 });
    const clientPage = await listInboxChats(client, projectId, { tab: 'all', limit: 50 });
    expect(staffPage.chats.find((c) => c.conversationId === chat.conversationId)?.unreadCount).toBe(
      1,
    );
    expect(
      clientPage.chats.find((c) => c.conversationId === chat.conversationId)?.unreadCount,
    ).toBe(0);
    const mateMark = await markChatRead(mate, projectId, chat.conversationId, {
      readUpTo: T1.toISOString(),
    });
    expect(new Date(mateMark.readUpTo).getTime()).toBe(T1.getTime());
    await db.query(`delete from users where id = any($1::uuid[])`, [[otherStaff, clientId]]);
  });

  it('returns not found for a foreign chat', async () => {
    await expect(
      markChatRead(asUser(userId, 'manager'), projectId, otherConversation, {
        readUpTo: T1.toISOString(),
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', status: 404 });
    await expect(
      markChatRead(asUser(userId, 'manager'), projectId, randomUUID(), {
        readUpTo: T1.toISOString(),
      }),
    ).rejects.toBeInstanceOf(AppError);
  });
});
