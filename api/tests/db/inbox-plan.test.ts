import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getPool } from '../../src/db/index.ts';
import { withTenant } from '../../src/lib/tenant/index.ts';
import {
  inboxDb,
  seedInboxChat,
  seedInboxProject,
  seedInboxVolume,
} from '../helpers/inbox-seed.ts';

// F3c §11.5. Synthetic 10k chats. Nothing here is a real WhatsApp thread.
// Text search over 400 ms is the Q5 line: the assertion budget is higher, the log is the decision.

// biome-ignore lint/style/noProcessEnv: test-only budget switch named by the F3c plan
const relax = process.env.INBOX_PERF_RELAX === '1' ? 2 : 1;
const budget = (ms: number) => ms * relax;

type Node = {
  'Node Type': string;
  'Relation Name'?: string;
  'Index Name'?: string;
  Plans?: Node[];
};
type Explain = { Plan: Node; 'Execution Time': number };

const db = inboxDb();

function walk(node: Node, out: Node[] = []): Node[] {
  out.push(node);
  for (const child of node.Plans ?? []) walk(child, out);
  return out;
}

async function explain(userId: string, query: ReturnType<typeof sql>): Promise<Explain> {
  const res = await withTenant({ userId, role: 'manager' }, async (tx) => {
    await tx.execute(sql`select set_config('statement_timeout', '2500ms', true)`);
    return tx.execute(query);
  });
  const cell = res.rows[0] as { 'QUERY PLAN': Explain[] } | undefined;
  const plan = cell?.['QUERY PLAN']?.[0];
  if (!plan) throw new Error('explain returned no plan');
  return plan;
}

describe('inbox plan', () => {
  beforeAll(() => db.connect());

  it('a small fixture inserts a chat', async () => {
    const world = await seedInboxProject(db);
    const chat = await seedInboxChat(db, world.projectId, world.numberId, {
      name: 'Lina',
      messages: [
        {
          direction: 'in',
          origin: 'customer',
          type: 'text',
          text: 'hello',
          ts: new Date(),
        },
      ],
    });
    const { rows } = await db.query(`select id from wa_conversations where id = $1`, [
      chat.conversationId,
    ]);
    expect(rows).toHaveLength(1);
    await db.query(`delete from projects where id = $1`, [world.projectId]);
    await db.query(`delete from users where id = $1`, [world.userId]);
  });

  it('10k chats: index scan for tab All, and text search is measured', async () => {
    const world = await seedInboxProject(db, {
      onboardedAt: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000),
    });
    try {
      await seedInboxVolume(db, world.projectId, world.numberId);
      const uid = world.userId;
      const project = world.projectId;

      const all = await explain(
        uid,
        sql`explain (analyze, format json)
            select c.id from wa_conversations c
            where c.project_id = ${project}::uuid and c.last_message_at is not null
            order by c.last_message_at desc, c.id desc
            limit 31`,
      );
      const nodes = walk(all.Plan);
      expect(nodes.some((n) => n['Index Name'] === 'wa_conversations_project_last_idx')).toBe(true);
      expect(
        nodes.some(
          (n) =>
            n['Node Type'] === 'Seq Scan' &&
            (n['Relation Name'] === 'wa_messages' || n['Relation Name'] === 'wa_conversations'),
        ),
      ).toBe(false);
      expect(all['Execution Time']).toBeLessThan(budget(100));

      const unread = await explain(
        uid,
        sql`explain (analyze, format json)
            select c.id
            from wa_conversations c
            join wa_numbers n on n.id = c.number_id
            left join wa_conversation_reads r on r.conversation_id = c.id and r.user_id = ${uid}::uuid
            where c.project_id = ${project}::uuid
              and c.last_message_at is not null
              and c.last_inbound_at > greatest(r.last_read_at, n.onboarded_at)
            order by c.last_message_at desc, c.id desc
            limit 31`,
      );
      expect(unread['Execution Time']).toBeLessThan(budget(250));

      const name = await explain(
        uid,
        sql`explain (analyze, format json)
            select c.id
            from wa_conversations c
            join contacts ct on ct.id = c.contact_id
            where c.project_id = ${project}::uuid
              and c.last_message_at is not null
              and ct.name ilike ${'%Contact 100%'} escape '\\'
            order by c.last_message_at desc, c.id desc
            limit 31`,
      );
      expect(name['Execution Time']).toBeLessThan(budget(250));

      const text = await explain(
        uid,
        sql`explain (analyze, format json)
            select c.id
            from wa_conversations c
            where c.project_id = ${project}::uuid
              and c.last_message_at is not null
              and exists (
                select 1 from wa_messages m
                where m.conversation_id = c.id and m.text ilike ${'%needleword%'} escape '\\'
              )
            order by c.last_message_at desc, c.id desc
            limit 31`,
      );
      // Measured numbers for Q5. Text search above 400 ms means stop and ask before pg_trgm.
        const textMiss = await explain(
          uid,
          sql`explain (analyze, format json)
            select c.id
            from wa_conversations c
            where c.project_id = ${project}::uuid
              and c.last_message_at is not null
              and exists (
                select 1 from wa_messages m
                where m.conversation_id = c.id and m.text ilike ${'%zzznomatch%'} escape '\\'
              )
            order by c.last_message_at desc, c.id desc
            limit 31`,
        );
        const measured = {
          all: Math.round(all['Execution Time']),
          unread: Math.round(unread['Execution Time']),
          name: Math.round(name['Execution Time']),
          text: Math.round(text['Execution Time']),
          textMiss: Math.round(textMiss['Execution Time']),
        };
        // Visible in the passing assertion message when this expect fails, and always in stderr.
        process.stderr.write(`inboxPlanMs ${JSON.stringify(measured)}\n`);
        expect(text['Execution Time']).toBeLessThan(budget(1500));
        expect(textMiss['Execution Time']).toBeLessThan(budget(1500));
    } finally {
      await db.query(`delete from projects where id = $1`, [world.projectId]);
      await db.query(`delete from users where id = $1`, [world.userId]);
    }
  }, 120_000);
});

afterAll(async () => {
  await db.end().catch(() => undefined);
  await getPool().end();
});
