import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { inboxDb, seedInboxChat, seedInboxProject } from '../../../../tests/helpers/inbox-seed.ts';
import { getPool } from '../../../db/index.ts';
import { AppError } from '../../../lib/errors/index.ts';
import type { ResolvedSession } from '../../../lib/http/route.ts';
import { getInboxThread } from './thread.ts';

const db = inboxDb();
const at = (iso: string) => new Date(iso);

function staff(userId: string): ResolvedSession {
  return {
    userId,
    role: 'manager',
    projectIds: [],
    locale: 'en',
    stage: 'active',
    sessionId: userId,
    name: 'Staff',
    email: 'staff@test.local',
  };
}

function sameMiss(err: unknown): { code: string; status: number; details: unknown } {
  expect(err).toBeInstanceOf(AppError);
  const e = err as AppError;
  return { code: e.code, status: e.status, details: e.details ?? null };
}

describe('inbox thread', () => {
  let projectId = '';
  let userId = '';
  let numberId = '';
  let otherProject = '';
  let otherUser = '';
  let otherConversation = '';
  let session: ResolvedSession;

  beforeAll(async () => {
    await db.connect();
    const world = await seedInboxProject(db);
    projectId = world.projectId;
    userId = world.userId;
    numberId = world.numberId;
    session = staff(userId);
    const other = await seedInboxProject(db);
    otherProject = other.projectId;
    otherUser = other.userId;
    const foreign = await seedInboxChat(db, other.projectId, other.numberId, {
      messages: [
        {
          direction: 'in',
          origin: 'customer',
          type: 'text',
          text: 'other',
          ts: at('2026-06-01T00:00:00Z'),
        },
      ],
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

  it('returns the header and a newest-first page with no cursor when the thread fits', async () => {
    const chat = await seedInboxChat(db, projectId, numberId, {
      messages: [
        {
          direction: 'in',
          origin: 'history',
          type: 'text',
          text: 'older',
          ts: at('2026-06-01T09:00:00Z'),
        },
        {
          direction: 'out',
          origin: 'app',
          type: 'text',
          text: 'newer',
          ts: at('2026-06-01T10:00:00Z'),
        },
      ],
    });
    const page = await getInboxThread(session, projectId, chat.conversationId, { limit: 50 });
    expect(page.chat.conversationId).toBe(chat.conversationId);
    expect(page.messages.map((m) => m.text)).toEqual(['newer', 'older']);
    expect(page.nextCursor).toBeNull();
    expect(page.messages.every((m) => !('wamid' in m))).toBe(true);
  });

  it('pages 220 messages, 40 sharing one timestamp, with no gaps or repeats', async () => {
    const chat = await seedInboxChat(db, projectId, numberId, {
      messages: [
        {
          direction: 'in',
          origin: 'customer',
          type: 'text',
          text: 'anchor',
          ts: at('2026-01-01T00:00:00Z'),
        },
      ],
    });
    await db.query(
      `insert into wa_messages
         (project_id, conversation_id, wa_message_id, direction, origin, type, text, ts)
       select $1, $2, 'wamid.bulk.' || g::text, 'in',
              case when g % 2 = 0 then 'history' else 'customer' end::message_origin,
              'text', 'm ' || g::text,
              case when g <= 40 then timestamptz '2026-06-01 12:00:00+00'
                   else timestamptz '2026-01-01 00:00:00+00' + (g || ' seconds')::interval end
       from generate_series(1, 219) g`,
      [projectId, chat.conversationId],
    );
    await db.query(
      `update wa_conversations set last_message_at = (
         select max(ts) from wa_messages where conversation_id = $1
       ) where id = $1`,
      [chat.conversationId],
    );
    const expected = await db.query<{ id: string }>(
      `select id from wa_messages where conversation_id = $1 order by ts desc, id desc`,
      [chat.conversationId],
    );
    const seen: string[] = [];
    let before: string | null = null;
    for (let i = 0; i < 10; i++) {
      const page = await getInboxThread(session, projectId, chat.conversationId, {
        limit: 50,
        ...(before ? { before } : {}),
      });
      seen.push(...page.messages.map((m) => m.id));
      before = page.nextCursor;
      if (!before) break;
    }
    expect(before).toBeNull();
    expect(seen).toEqual(expected.rows.map((r) => r.id));
    expect(new Set(seen).size).toBe(220);
  });

  it('keeps rows that differ only below a millisecond', async () => {
    const chat = await seedInboxChat(db, projectId, numberId, {
      messages: [
        {
          direction: 'in',
          origin: 'customer',
          type: 'text',
          text: 'ms',
          ts: at('2026-06-01T12:00:00.200Z'),
        },
      ],
    });
    const hi = randomUUID();
    const lo = randomUUID();
    await db.query(
      `update wa_messages set ts = '2026-06-01T12:00:00.200000Z' where conversation_id = $1`,
      [chat.conversationId],
    );
    await db.query(
      `insert into wa_messages
         (id, project_id, conversation_id, wa_message_id, direction, origin, type, text, ts)
       values ($1, $2, $3, $4, 'in', 'customer', 'text', 'hi', '2026-06-01T12:00:00.123457Z'),
              ($5, $2, $3, $6, 'in', 'history', 'text', 'lo', '2026-06-01T12:00:00.123456Z')`,
      [hi, projectId, chat.conversationId, `wamid.${hi}`, lo, `wamid.${lo}`],
    );
    const seen: string[] = [];
    let before: string | null = null;
    for (let i = 0; i < 4; i++) {
      const page = await getInboxThread(session, projectId, chat.conversationId, {
        limit: 1,
        ...(before ? { before } : {}),
      });
      expect(page.messages).toHaveLength(1);
      seen.push(page.messages[0]?.id ?? '');
      before = page.nextCursor;
      if (!before) break;
    }
    expect(seen).toHaveLength(3);
    expect(seen).toContain(hi);
    expect(seen).toContain(lo);
    expect(before).toBeNull();
  });

  it('interleaves history and live by timestamp', async () => {
    const chat = await seedInboxChat(db, projectId, numberId, {
      messages: [
        {
          direction: 'in',
          origin: 'history',
          type: 'text',
          text: 'h1',
          ts: at('2026-06-02T11:00:00Z'),
        },
        {
          direction: 'in',
          origin: 'customer',
          type: 'text',
          text: 'live',
          ts: at('2026-06-02T10:00:00Z'),
        },
        {
          direction: 'in',
          origin: 'history',
          type: 'text',
          text: 'h0',
          ts: at('2026-06-02T09:00:00Z'),
        },
      ],
    });
    const page = await getInboxThread(session, projectId, chat.conversationId, { limit: 10 });
    expect(page.messages.map((m) => m.origin)).toEqual(['history', 'customer', 'history']);
  });

  it('rejects a bad cursor', async () => {
    const chat = await seedInboxChat(db, projectId, numberId, {
      messages: [
        {
          direction: 'in',
          origin: 'customer',
          type: 'text',
          text: 'one',
          ts: at('2026-06-03T00:00:00Z'),
        },
      ],
    });
    await expect(
      getInboxThread(session, projectId, chat.conversationId, { before: '%%%' }),
    ).rejects.toMatchObject({
      code: 'VALIDATION',
      details: { issues: [{ path: 'cursor', code: 'invalid' }] },
    });
  });

  it('uses one not-found for an unknown id, another project, and another client', async () => {
    const chat = await seedInboxChat(db, projectId, numberId, {
      messages: [
        {
          direction: 'in',
          origin: 'customer',
          type: 'text',
          text: 'mine',
          ts: at('2026-06-04T00:00:00Z'),
        },
      ],
    });
    const misses: Array<{ code: string; status: number; details: unknown }> = [];
    for (const run of [
      () => getInboxThread(session, projectId, randomUUID(), {}),
      () => getInboxThread(session, projectId, otherConversation, {}),
      () => getInboxThread(session, otherProject, chat.conversationId, {}),
    ]) {
      try {
        await run();
        throw new Error('expected not found');
      } catch (err) {
        misses.push(sameMiss(err));
      }
    }
    const clientId = randomUUID();
    await db.query(
      `insert into users (id, email, name, role, status) values ($1, $2, 'Client', 'client', 'active')`,
      [clientId, `thread-client-${clientId.slice(0, 8)}@test.local`],
    );
    await db.query(`insert into project_members (project_id, user_id) values ($1, $2)`, [
      otherProject,
      clientId,
    ]);
    try {
      await getInboxThread(
        { ...session, userId: clientId, role: 'client', projectIds: [otherProject] },
        projectId,
        chat.conversationId,
        {},
      );
      throw new Error('expected not found');
    } catch (err) {
      misses.push(sameMiss(err));
    }
    await db.query(`delete from users where id = $1`, [clientId]);
    expect(new Set(misses.map((m) => JSON.stringify(m))).size).toBe(1);
    expect(misses[0]).toEqual({ code: 'NOT_FOUND', status: 404, details: null });
  });
});
