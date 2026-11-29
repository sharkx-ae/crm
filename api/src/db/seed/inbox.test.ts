import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { inboxDb, seedInboxChat, seedInboxProject } from '../../../tests/helpers/inbox-seed.ts';
import { withSystem } from '../../lib/tenant/index.ts';
import { getPool } from '../index.ts';
import { seedInbox } from './inbox.ts';

const db = inboxDb();
const now = new Date('2026-06-15T09:00:00.000Z');
const at = (iso: string) => new Date(iso);

describe('inbox demo seed', () => {
  let projectId = '';
  let userId = '';
  let numberId = '';

  beforeAll(async () => {
    await db.connect();
    const world = await seedInboxProject(db, { onboardedAt: now });
    projectId = world.projectId;
    userId = world.userId;
    numberId = world.numberId;
    await seedInboxChat(db, projectId, numberId, {
      messages: [
        {
          direction: 'out',
          origin: 'app',
          type: 'text',
          text: 'hello',
          ts: at('2026-06-01T10:00:00Z'),
        },
        {
          direction: 'in',
          origin: 'customer',
          type: 'text',
          text: 'hi',
          ts: at('2026-06-10T10:00:00Z'),
        },
      ],
    });
    await withSystem(projectId, (tx) => seedInbox(tx, { projectId, numberIds: [numberId], now }));
  });

  afterAll(async () => {
    if (projectId) await db.query('delete from projects where id = $1', [projectId]);
    if (userId) await db.query('delete from users where id = $1', [userId]);
    await db.end();
    await getPool().end();
  });

  it('is synthetic, leaves unread rows, and adds a long thread with Arabic and media', async () => {
    const numbers = await db.query<{ health: string; onboarded_at: Date; label: string | null }>(
      'select health, onboarded_at, label from wa_numbers where project_id = $1 order by created_at',
      [projectId],
    );
    expect(numbers.rows.some((n) => n.health === 'broken' && n.label === 'Old line')).toBe(true);
    const live = numbers.rows.find((n) => n.health !== 'broken');
    expect(now.getTime() - new Date(live?.onboarded_at ?? 0).getTime()).toBe(
      45 * 24 * 60 * 60 * 1000,
    );

    const conv = await db.query<{ last_inbound_at: Date | null; last_outbound_at: Date | null }>(
      'select last_inbound_at, last_outbound_at from wa_conversations where project_id = $1',
      [projectId],
    );
    // The fixture chat has both directions; the seeded demo thread is its own history-only chat.
    expect(conv.rows).toHaveLength(2);
    const withReply = conv.rows.filter((c) => c.last_outbound_at !== null);
    expect(withReply).toHaveLength(1);
    expect(conv.rows.every((c) => c.last_inbound_at !== null)).toBe(true);
    const fixtureChat = withReply[0];
    expect(new Date(fixtureChat?.last_inbound_at ?? 0).getTime()).toBeGreaterThan(
      new Date(live?.onboarded_at ?? 0).getTime(),
    );

    const messages = await db.query<{ wa_message_id: string; type: string; text: string | null }>(
      'select wa_message_id, type, text from wa_messages where project_id = $1',
      [projectId],
    );
    const added = messages.rows.filter((m) => m.wa_message_id.startsWith('seed-inbox-'));
    expect(added.length).toBe(60);
    expect(added.some((m) => m.text?.includes('مرحبا'))).toBe(true);
    expect(added.some((m) => m.type === 'image')).toBe(true);
    expect(
      messages.rows.every(
        (m) => m.wa_message_id.startsWith('seed-') || m.wa_message_id.startsWith('wamid.'),
      ),
    ).toBe(true);
  });
});
