import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { inboxDb, seedInboxChat, seedInboxProject } from '../../../../tests/helpers/inbox-seed.ts';
import { getPool } from '../../../db/index.ts';
import type { ResolvedSession } from '../../../lib/http/route.ts';
import { listInboxChats } from './list.ts';
import { getInboxSummary } from './summary.ts';

const db = inboxDb();
const at = (iso: string) => new Date(iso);
const ON = at('2026-01-01T00:00:00Z');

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

describe('inbox list and summary', () => {
  let projectId = '';
  let userId = '';
  let numberId = '';
  let otherNumber = '';
  let session: ResolvedSession;

  beforeAll(async () => {
    await db.connect();
    const world = await seedInboxProject(db, { onboardedAt: ON, label: 'Main' });
    projectId = world.projectId;
    userId = world.userId;
    numberId = world.numberId;
    session = staff(userId);
    await db.query(`update wa_numbers set created_at = $2 where id = $1`, [
      numberId,
      at('2020-01-01T00:00:00Z'),
    ]);
    const second = await db.query<{ id: string }>(
      `insert into wa_numbers (project_id, phone_e164, phone_number_id, waba_id, label, health, onboarded_at, created_at)
       values ($1, $2, $3, $4, 'Other', 'broken', $5, $6) returning id`,
      [
        projectId,
        `+9714${userId.replaceAll(/\D/g, '').padEnd(8, '7').slice(0, 8)}`,
        `pn-${userId}`,
        `waba-${userId}`,
        ON,
        at('2020-02-01T00:00:00Z'),
      ],
    );
    otherNumber = second.rows[0]?.id ?? '';
  });

  afterAll(async () => {
    if (projectId) await db.query(`delete from projects where id = $1`, [projectId]);
    if (userId) await db.query(`delete from users where id = $1`, [userId]);
    await db.end();
    await getPool().end();
  });

  it('orders by last message, pages equal timestamps, and counts unread', async () => {
    const tie = at('2026-06-01T12:00:00.000Z');
    const ids: string[] = [];
    for (const name of ['Tie A', 'Tie B', 'Tie C']) {
      const chat = await seedInboxChat(db, projectId, numberId, {
        name,
        messages: [{ direction: 'in', origin: 'customer', type: 'text', text: name, ts: tie }],
      });
      ids.push(chat.conversationId);
    }
    const expected = [...ids].sort().reverse();
    const seen: string[] = [];
    let cursor: string | null = null;
    for (let i = 0; i < 3; i++) {
      const page = await listInboxChats(session, projectId, {
        tab: 'all',
        limit: 1,
        ...(cursor ? { cursor } : {}),
      });
      expect(page.chats).toHaveLength(1);
      seen.push(page.chats[0]?.conversationId ?? '');
      cursor = page.nextCursor;
    }
    expect(seen).toEqual(expected);
    expect(new Set(seen).size).toBe(3);

    const live = await seedInboxChat(db, projectId, numberId, {
      name: 'Lina',
      phone: '+971501110000',
      messages: [
        {
          direction: 'in',
          origin: 'history',
          type: 'text',
          text: 'old',
          ts: at('2025-06-01T00:00:00Z'),
        },
        {
          direction: 'in',
          origin: 'customer',
          type: 'text',
          text: 'hello there',
          ts: at('2026-06-02T00:00:00Z'),
        },
        {
          direction: 'in',
          origin: 'customer',
          type: 'text',
          text: 'again',
          ts: at('2026-06-03T00:00:00Z'),
        },
      ],
      lead: { status: 'mql' },
    });
    await db.query(
      `insert into leads (project_id, contact_id, source, status, is_test, created_at)
       values ($1, $2, 'whatsapp', 'sql', true, $3)`,
      [projectId, live.contactId, at('2026-12-01T00:00:00Z')],
    );
    const closed = await seedInboxChat(db, projectId, numberId, {
      name: 'Closed',
      messages: [
        {
          direction: 'in',
          origin: 'customer',
          type: 'text',
          text: 'x',
          ts: at('2026-06-04T00:00:00Z'),
        },
      ],
      lead: { status: 'not_qualified' },
    });
    const photo = await seedInboxChat(db, projectId, otherNumber, {
      name: 'Photo',
      messages: [
        {
          direction: 'in',
          origin: 'customer',
          type: 'image',
          text: 'caption',
          ts: at('2026-06-05T00:00:00Z'),
        },
      ],
    });
    const odd = await seedInboxChat(db, projectId, numberId, {
      name: 'pct%_a\\b',
      messages: [
        {
          direction: 'in',
          origin: 'customer',
          type: 'text',
          text: 'rareword inside',
          ts: at('2026-02-01T00:00:00Z'),
        },
        {
          direction: 'out',
          origin: 'app',
          type: 'text',
          text: 'later',
          ts: at('2026-06-06T00:00:00Z'),
        },
      ],
    });

    const all = await listInboxChats(session, projectId, { tab: 'all', limit: 50 });
    const byId = new Map(all.chats.map((c) => [c.conversationId, c]));
    expect(byId.get(live.conversationId)?.unreadCount).toBe(2);
    expect(byId.get(live.conversationId)?.lead).toEqual({ id: expect.any(String), status: 'mql' });
    expect(byId.get(closed.conversationId)?.lead).toBeNull();
    expect(byId.get(photo.conversationId)?.lastPreview).toBeNull();
    expect(byId.get(photo.conversationId)?.lastType).toBe('image');
    expect(byId.get(photo.conversationId)?.contactPhoneDisplay.startsWith('+')).toBe(true);

    const unread = await listInboxChats(session, projectId, { tab: 'unread', limit: 50 });
    const unreadIds = new Set(unread.chats.map((c) => c.conversationId));
    for (const chat of all.chats) {
      expect(unreadIds.has(chat.conversationId)).toBe(chat.unreadCount > 0);
    }

    const chip = await listInboxChats(session, projectId, {
      tab: 'all',
      numberId: otherNumber,
      limit: 50,
    });
    expect(chip.chats.map((c) => c.conversationId)).toEqual([photo.conversationId]);

    const byName = await listInboxChats(session, projectId, { tab: 'all', q: 'lina', limit: 50 });
    expect(byName.chats.map((c) => c.conversationId)).toContain(live.conversationId);
    const byPhone = await listInboxChats(session, projectId, {
      tab: 'all',
      q: '050 111',
      limit: 50,
    });
    expect(byPhone.chats.map((c) => c.conversationId)).toContain(live.conversationId);
    const byText = await listInboxChats(session, projectId, {
      tab: 'all',
      q: 'rareword',
      limit: 50,
    });
    expect(byText.chats.map((c) => c.conversationId)).toEqual([odd.conversationId]);
    const short = await listInboxChats(session, projectId, { tab: 'all', q: 'Li', limit: 50 });
    expect(short.chats.map((c) => c.conversationId)).toContain(live.conversationId);
    expect(short.chats.map((c) => c.conversationId)).not.toContain(odd.conversationId);
    const literal = await listInboxChats(session, projectId, {
      tab: 'all',
      q: 'pct%_a\\b',
      limit: 50,
    });
    expect(literal.chats.map((c) => c.conversationId)).toEqual([odd.conversationId]);

    const summary = await getInboxSummary(session, projectId);
    expect(summary.numbers.map((n) => n.id)).toEqual([numberId, otherNumber]);
    const main = summary.numbers.find((n) => n.id === numberId);
    const other = summary.numbers.find((n) => n.id === otherNumber);
    expect(other?.health).toBe('broken');
    expect(other?.unreadChats).toBe(1);
    expect(summary.unreadChats).toBe((main?.unreadChats ?? 0) + (other?.unreadChats ?? 0));
    expect(summary.totalChats).toBe(all.chats.length);
    expect(summary.servedAt).toMatch(/Z$/);

    const clientUser = randomUUID();
    await db.query(
      `insert into users (id, email, name, role, status) values ($1, $2, 'Client', 'client', 'active')`,
      [clientUser, `inbox-client-${clientUser.slice(0, 8)}@test.local`],
    );
    await db.query(`insert into project_members (project_id, user_id) values ($1, $2)`, [
      projectId,
      clientUser,
    ]);
    const clientSummary = await getInboxSummary(
      { ...session, userId: clientUser, role: 'client', projectIds: [projectId] },
      projectId,
    );
    expect(clientSummary.numbers.map((n) => n.id)).toEqual(summary.numbers.map((n) => n.id));
    expect(clientSummary.totalChats).toBe(summary.totalChats);
    await db.query(`delete from users where id = $1`, [clientUser]);

    await db.query(`update wa_numbers set onboarded_at = $2 where id = $1`, [
      numberId,
      at('2026-12-01T00:00:00Z'),
    ]);
    const after = await listInboxChats(session, projectId, { tab: 'all', limit: 50 });
    const liveAfter = after.chats.find((c) => c.conversationId === live.conversationId);
    expect(liveAfter?.unreadCount).toBe(0);
  });
});
