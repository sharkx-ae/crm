import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { rawClient } from '../helpers/db.ts';

// 0026: a WhatsApp chat is not a lead. The migration removes only the leads the system opened from a chat that nobody
// has touched; every lead a person marked, moved, noted or merged a form into stays. Runs the migration's own DELETE
// inside a transaction that is rolled back.
const statements = readFileSync('src/db/migrations/0026_chats_are_not_leads.sql', 'utf8')
  .split('--> statement-breakpoint')
  .map((s) => s.trim())
  .filter((s) => /^DELETE/m.test(s.replace(/^--.*$/gm, '').trim()));

const client = rawClient();
beforeAll(() => client.connect());
afterAll(() => client.end());

describe('migration 0026', () => {
  it('has the cleanup statement', () => {
    expect(statements).toHaveLength(1);
  });

  it('removes untouched system-made WhatsApp leads and keeps every other lead', async () => {
    const projectId = randomUUID();
    await client.query('begin');
    try {
      await client.query('insert into projects (id, name) values ($1, $2)', [
        projectId,
        `P ${projectId}`,
      ]);
      const lead = async (source: string, status: string, events: string[]): Promise<string> => {
        const contact = (
          await client.query<{ id: string }>(
            `insert into contacts (project_id, name, phone_e164) values ($1, 'C', $2) returning id`,
            [projectId, `+9715${Math.floor(1e7 + Math.random() * 9e7)}`],
          )
        ).rows[0]?.id;
        const id = (
          await client.query<{ id: string }>(
            `insert into leads (project_id, contact_id, source, status)
             values ($1, $2, $3::source, $4::lead_status) returning id`,
            [projectId, contact, source, status],
          )
        ).rows[0]?.id as string;
        for (const kind of events) {
          await client.query(
            `insert into lead_events (project_id, lead_id, kind, actor_kind)
             values ($1, $2, $3, 'system')`,
            [projectId, id, kind],
          );
        }
        return id;
      };

      const untouched = await lead('whatsapp', 'new', ['created', 'assigned']);
      const bare = await lead('whatsapp', 'new', []);
      const marked = await lead('whatsapp', 'mql', ['created', 'status_changed']);
      const closed = await lead('whatsapp', 'not_qualified', ['created']);
      const merged = await lead('whatsapp', 'new', ['created', 'merged']);
      const moved = await lead('whatsapp', 'new', ['created', 'stage_changed']);
      const noted = await lead('whatsapp', 'new', ['created']);
      await client.query(`insert into notes (project_id, lead_id, text) values ($1, $2, 'call')`, [
        projectId,
        noted,
      ]);
      const form = await lead('website', 'new', ['created']);
      const ad = await lead('meta', 'new', ['created']);

      for (const s of statements) await client.query(s);

      const left = new Set(
        (
          await client.query<{ id: string }>('select id from leads where project_id = $1', [
            projectId,
          ])
        ).rows.map((r) => r.id),
      );
      expect(left.has(untouched)).toBe(false);
      expect(left.has(bare)).toBe(false);
      for (const kept of [marked, closed, merged, moved, noted, form, ad]) {
        expect(left.has(kept), kept).toBe(true);
      }
      // The contacts stay, so each removed lead is simply a chat again.
      const contacts = await client.query<{ n: string }>(
        'select count(*) as n from contacts where project_id = $1',
        [projectId],
      );
      expect(Number(contacts.rows[0]?.n)).toBe(9);

      // A second run finds nothing more to remove.
      for (const s of statements) await client.query(s);
      const again = await client.query<{ n: string }>(
        'select count(*) as n from leads where project_id = $1',
        [projectId],
      );
      expect(Number(again.rows[0]?.n)).toBe(7);
    } finally {
      await client.query('rollback');
    }
  });
});
