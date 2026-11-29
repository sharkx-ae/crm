import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { inboxDb, seedInboxChat, seedInboxProject } from '../../../../tests/helpers/inbox-seed.ts';
import { getPool } from '../../../db/index.ts';
import { withTenant } from '../../../lib/tenant/index.ts';
import { markerJoin, unreadFilterSql } from './unread.ts';

const db = inboxDb();
const at = (iso: string) => new Date(iso);

async function unread(userId: string, conversationId: string): Promise<boolean> {
  const res = await withTenant({ userId, role: 'manager' }, (tx) =>
    tx.execute<{ unread: boolean | null }>(sql`
      select (${unreadFilterSql()}) as unread
      from wa_conversations c
      join wa_numbers n on n.id = c.number_id
      ${markerJoin(userId)}
      where c.id = ${conversationId}::uuid`),
  );
  return res.rows[0]?.unread === true;
}

describe('unread baseline', () => {
  const world = { projectId: '', userId: '', numberId: '' };

  beforeAll(async () => {
    await db.connect();
    const seeded = await seedInboxProject(db, { onboardedAt: at('2026-01-01T00:00:00Z') });
    world.projectId = seeded.projectId;
    world.userId = seeded.userId;
    world.numberId = seeded.numberId;
  });

  afterAll(async () => {
    if (world.projectId) await db.query(`delete from projects where id = $1`, [world.projectId]);
    if (world.userId) await db.query(`delete from users where id = $1`, [world.userId]);
    await db.end();
    await getPool().end();
  });

  it('no marker: history is read, a later inbound is unread', async () => {
    const history = await seedInboxChat(db, world.projectId, world.numberId, {
      messages: [
        {
          direction: 'in',
          origin: 'history',
          type: 'text',
          text: 'old',
          ts: at('2025-06-01T00:00:00Z'),
        },
      ],
    });
    const live = await seedInboxChat(db, world.projectId, world.numberId, {
      messages: [
        {
          direction: 'in',
          origin: 'customer',
          type: 'text',
          text: 'new',
          ts: at('2026-06-01T00:00:00Z'),
        },
      ],
    });
    expect(await unread(world.userId, history.conversationId)).toBe(false);
    expect(await unread(world.userId, live.conversationId)).toBe(true);
  });

  it('a marker after onboarded_at wins when it is later, and a null inbound is not unread', async () => {
    const marked = await seedInboxChat(db, world.projectId, world.numberId, {
      messages: [
        {
          direction: 'in',
          origin: 'customer',
          type: 'text',
          text: 'seen',
          ts: at('2026-03-01T00:00:00Z'),
        },
      ],
      readBy: { userId: world.userId, lastReadAt: at('2026-04-01T00:00:00Z') },
    });
    const earlyMarker = await seedInboxChat(db, world.projectId, world.numberId, {
      messages: [
        {
          direction: 'in',
          origin: 'customer',
          type: 'text',
          text: 'after',
          ts: at('2026-05-01T00:00:00Z'),
        },
      ],
      readBy: { userId: world.userId, lastReadAt: at('2025-01-01T00:00:00Z') },
    });
    const silent = await seedInboxChat(db, world.projectId, world.numberId, {
      messages: [
        {
          direction: 'out',
          origin: 'app',
          type: 'text',
          text: 'only out',
          ts: at('2026-06-02T00:00:00Z'),
        },
      ],
    });
    expect(await unread(world.userId, marked.conversationId)).toBe(false);
    expect(await unread(world.userId, earlyMarker.conversationId)).toBe(true);
    expect(await unread(world.userId, silent.conversationId)).toBe(false);
  });
});
