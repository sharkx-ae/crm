import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../../src/app.ts';
import { getPool } from '../../src/db/index.ts';
import { stopQueue } from '../../src/lib/queue/index.ts';
import { type ObjectHandler, processWebhookRow } from '../../src/modules/webhooks/index.ts';
import { processWhatsappPayload } from '../../src/modules/whatsapp/process.ts';
import { rawClient } from '../helpers/db.ts';
import {
  deliverBody,
  deliverFixture,
  newWaClient,
  uniqueBody,
  type WaClient,
} from '../helpers/wa-client.ts';
import { metaTestEnv, WA_FIXTURE, waFixture } from '../helpers/whatsapp.ts';

// F3b T8 (plan §9.3 "History sync" and "Idempotent shuffled replay"). Hand-built fixtures only; nothing was checked against
// real Meta.
const enqueue = vi.fn(async (..._a: unknown[]) => 'job-1');
const raw = rawClient();
let app: FastifyInstance;
const handlers = new Map<string, ObjectHandler>([
  ['whatsapp_business_account', processWhatsappPayload],
]);

beforeAll(async () => {
  await raw.connect();
  app = await buildApp(metaTestEnv(), { enqueue: enqueue as never });
  await app.ready();
});
afterAll(async () => {
  await app.close();
  await stopQueue();
  await raw.end();
  await getPool().end();
});

const run = (id: string) => processWebhookRow(id, handlers);
const feed = (name: string, c: WaClient) => deliverFixture(app, name, c);
const n = async (sql: string, params: unknown[]): Promise<number> =>
  Number((await raw.query<{ n: string }>(sql, params)).rows[0]?.n);
const count = (table: string, c: WaClient) =>
  n(`select count(*) as n from ${table} where project_id = $1`, [c.projectId]);
const numberOf = async (c: WaClient) =>
  (
    await raw.query<{ sync_state: string; sync_pct: number; sync_last_chunk_at: Date | null }>(
      'select sync_state, sync_pct, sync_last_chunk_at from wa_numbers where id = $1',
      [c.numberId],
    )
  ).rows[0];
const syncAudits = (c: WaClient) =>
  raw
    .query<{ meta: { from: string; to: string; pct: number } }>(
      `select meta from audit_log where project_id = $1 and action = 'wa_number.sync_changed' order by at, id`,
      [c.projectId],
    )
    .then((r) => r.rows.map((x) => x.meta));

describe('history chunks', () => {
  it('imports chats as contacts, conversations and messages, and skips groups and threads with no phone', async () => {
    const c = await newWaClient();
    const id = await feed('history-chunk-1', c);
    const out = await run(id);
    // two threads recorded (customer 1 with two messages, customer 2 with the media placeholder); the group thread skipped
    expect(out.counts).toMatchObject({
      history_chunks: 1,
      history_threads: 2,
      history_messages_new: 3,
    });
    expect(out.error).toBe('skipped_items:1');
    expect(await count('contacts', c)).toBe(2);
    expect(await count('wa_conversations', c)).toBe(2);
    expect(await count('wa_messages', c)).toBe(3);
    const rows = (
      await raw.query<{ direction: string; origin: string; type: string; text: string | null }>(
        `select m.direction, m.origin, m.type, m.text from wa_messages m where m.project_id = $1 order by m.ts`,
        [c.projectId],
      )
    ).rows;
    expect(rows.map((r) => [r.direction, r.origin, r.type])).toEqual([
      ['in', 'history', 'text'],
      ['out', 'history', 'text'],
      ['in', 'history', 'other'],
    ]);
  });

  it('creates no lead, no bell, no owner and no lead audit for any chat (Q1)', async () => {
    const c = await newWaClient();
    for (const name of ['history-chunk-1', 'history-chunk-2', 'history-chunk-3']) {
      await run(await feed(name, c));
    }
    expect(await count('wa_messages', c)).toBeGreaterThan(5);
    expect(await count('leads', c)).toBe(0);
    expect(await count('notifications', c)).toBe(0);
    expect(await count('lead_events', c)).toBe(0);
    expect(
      await n(
        `select count(*) as n from audit_log where project_id = $1 and action like 'lead.%'`,
        [c.projectId],
      ),
    ).toBe(0);
    // one change-feed row per new chat, not per message
    expect(
      await n(`select count(*) as n from change_feed where project_id = $1 and kind = 'message'`, [
        c.projectId,
      ]),
    ).toBe(await count('wa_conversations', c));
  });

  it('moves the number to syncing with the chunk progress, audits the state change once, and never says done itself', async () => {
    const c = await newWaClient();
    await run(await feed('history-chunk-1', c));
    expect(await numberOf(c)).toMatchObject({ sync_state: 'syncing', sync_pct: 30 });
    expect((await numberOf(c))?.sync_last_chunk_at).not.toBeNull();
    await run(await feed('history-chunk-2', c));
    await run(await feed('history-chunk-3', c));
    expect(await numberOf(c)).toMatchObject({ sync_state: 'syncing', sync_pct: 100 }); // the watchdog decides done (T9)
    expect(await syncAudits(c)).toEqual([{ from: 'none', to: 'syncing', pct: 30 }]);
    expect(
      await n(`select count(*) as n from change_feed where project_id = $1 and kind = 'health'`, [
        c.projectId,
      ]),
    ).toBe(3); // 30, 70 and 100: three visible changes, none per thread
  });

  it('keeps progress monotonic when chunks arrive out of order', async () => {
    const c = await newWaClient();
    await run(await feed('history-chunk-3', c));
    expect((await numberOf(c))?.sync_pct).toBe(100);
    await run(await feed('history-chunk-1', c));
    await run(await feed('history-chunk-2', c));
    expect(await numberOf(c)).toMatchObject({ sync_state: 'syncing', sync_pct: 100 });
    expect(await syncAudits(c)).toHaveLength(1);
  });

  it('merges the media follow-up into the placeholder row (type and caption), whichever comes first', async () => {
    for (const order of [
      ['history-chunk-1', 'history-media-followup'],
      ['history-media-followup', 'history-chunk-1'],
    ]) {
      const c = await newWaClient();
      for (const name of order) await run(await feed(name, c));
      const rows = (
        await raw.query<{ type: string; text: string | null }>(
          `select type, text from wa_messages where project_id = $1 and wa_message_id like '%hist_media_1'`,
          [c.projectId],
        )
      ).rows;
      expect(rows, order.join(' then ')).toEqual([{ type: 'image', text: 'Before and after' }]);
    }
  });

  it('a business media follow-up with no customer phone merges into the placeholder and adds no contact', async () => {
    const c = await newWaClient();
    await run(await feed('history-chunk-1', c));
    const wamid = `wamid.F3B_${c.t.nonce}_hist_media_1`;
    const body = uniqueBody(
      Buffer.from(
        JSON.stringify({
          object: 'whatsapp_business_account',
          entry: [
            {
              id: c.t.waba1,
              changes: [
                {
                  field: 'history',
                  value: {
                    messaging_product: 'whatsapp',
                    metadata: {
                      display_phone_number: '971500000100',
                      phone_number_id: c.t.phoneNumberId1,
                    },
                    messages: [
                      {
                        from: '971500000100',
                        id: wamid,
                        timestamp: '1779000003',
                        type: 'image',
                        image: { caption: 'From the business', mime_type: 'image/jpeg', id: '1' },
                      },
                    ],
                  },
                },
              ],
            },
          ],
        }),
      ),
    );
    await run(await deliverBody(app, body));
    const rows = (
      await raw.query<{ type: string; text: string | null }>(
        `select type, text from wa_messages where project_id = $1 and wa_message_id = $2`,
        [c.projectId, wamid],
      )
    ).rows;
    expect(rows).toEqual([{ type: 'image', text: 'From the business' }]);
    expect(await count('contacts', c)).toBe(2);
  });

  it('a business follow-up that arrives before its placeholder stores nothing', async () => {
    const c = await newWaClient();
    const body = uniqueBody(
      Buffer.from(
        JSON.stringify({
          object: 'whatsapp_business_account',
          entry: [
            {
              id: c.t.waba1,
              changes: [
                {
                  field: 'history',
                  value: {
                    messaging_product: 'whatsapp',
                    metadata: {
                      display_phone_number: '971500000100',
                      phone_number_id: c.t.phoneNumberId1,
                    },
                    messages: [
                      {
                        from: '971500000100',
                        id: `wamid.F3B_${c.t.nonce}_only_business`,
                        timestamp: '1779000003',
                        type: 'image',
                      },
                    ],
                  },
                },
              ],
            },
          ],
        }),
      ),
    );
    await run(await deliverBody(app, body));
    expect(await count('wa_messages', c)).toBe(0);
    expect(await count('contacts', c)).toBe(0);
  });

  it('a chunk that arrives after the sync was marked missed is still processed and restarts it', async () => {
    const c = await newWaClient();
    await raw.query(`update wa_numbers set sync_state = 'missed' where id = $1`, [c.numberId]);
    await run(await feed('history-chunk-1', c));
    expect(await count('wa_messages', c)).toBe(3);
    expect((await numberOf(c))?.sync_state).toBe('syncing');
    expect(await syncAudits(c)).toEqual([{ from: 'missed', to: 'syncing', pct: 30 }]);
  });

  it('a declined history (error 2593109) marks the number declined, audits it and stores nothing', async () => {
    const c = await newWaClient();
    const id = await feed('history-declined', c);
    const out = await run(id);
    expect(out.error).toBe('history_declined');
    expect((await numberOf(c))?.sync_state).toBe('declined');
    expect(await syncAudits(c)).toEqual([{ from: 'none', to: 'declined', pct: 0 }]);
    expect(await count('wa_messages', c)).toBe(0);
    expect(await count('contacts', c)).toBe(0);
  });

  it('any other history error is recorded by code, alerted by code, and changes nothing else', async () => {
    const c = await newWaClient();
    const before = await n(
      `select count(*) as n from error_log where fingerprint = 'wa.history:error:2593999'`,
      [],
    );
    const out = await run(await feed('history-error-other', c));
    expect(out.error).toBe('history_error:2593999');
    expect(
      await n(
        `select count(*) as n from error_log where fingerprint = 'wa.history:error:2593999'`,
        [],
      ),
    ).toBe(before + 1);
    expect((await numberOf(c))?.sync_state).toBe('none');
  });

  it('history for an unknown number creates nothing', async () => {
    const c = await newWaClient();
    const body = uniqueBody(
      waFixture('history-chunk-1', { ...c.t, phoneNumberId1: '119999999999998' }),
    );
    const out = await run(await deliverBody(app, body));
    expect(out.error).toBe('unknown_number');
    expect(await count('contacts', c)).toBe(0);
  });
});

describe('contact names from the Business app (smb_app_state_sync)', () => {
  it('fills the name of an existing contact that has none, never overwrites, never creates', async () => {
    const c = await newWaClient();
    await run(await feed('history-chunk-1', c)); // creates customer 1 and 2 without names
    expect(
      await n(`select count(*) as n from contacts where project_id = $1 and name is null`, [
        c.projectId,
      ]),
    ).toBe(2);
    const out = await run(await feed('state-sync-add-existing', c));
    expect(out.counts).toMatchObject({ state_sync_named: 1 });
    const named = await raw.query<{ name: string }>(
      `select name from contacts where project_id = $1 and phone_e164 = $2`,
      [c.projectId, WA_FIXTURE.customer(1)],
    );
    expect(named.rows[0]?.name).toBe('Layla Hassan');

    // a second sync with another name does not overwrite
    await raw.query(
      `update contacts set name = 'Chosen Name' where project_id = $1 and phone_e164 = $2`,
      [c.projectId, WA_FIXTURE.customer(1)],
    );
    const again = await run(await feed('state-sync-add-existing', c));
    expect(again.counts).toMatchObject({ state_sync_ignored: 1 });
    expect(
      (
        await raw.query<{ name: string }>(
          `select name from contacts where project_id = $1 and phone_e164 = $2`,
          [c.projectId, WA_FIXTURE.customer(1)],
        )
      ).rows[0]?.name,
    ).toBe('Chosen Name');
  });

  it('ignores a removal, and a contact we do not have is not created', async () => {
    const c = await newWaClient();
    await run(await feed('history-chunk-1', c));
    const removal = await run(await feed('state-sync-remove', c));
    expect(removal.counts).toMatchObject({ state_sync_ignored: 1 });

    const empty = await newWaClient();
    const out = await run(await feed('state-sync-add-existing', empty));
    expect(out.counts).toMatchObject({ state_sync_pending: 1 });
    expect(await count('contacts', empty)).toBe(0);
  });

  it('keeps a name that arrives before any chat, and puts it on the contact when the chat is stored', async () => {
    const c = await newWaClient();
    const out = await run(await feed('state-sync-add-existing', c));
    expect(out.counts).toMatchObject({ state_sync_pending: 1 });
    expect(await count('contacts', c)).toBe(0);
    await run(await feed('history-chunk-1', c));
    const named = await raw.query<{ name: string | null }>(
      `select name from contacts where project_id = $1 and phone_e164 = $2`,
      [c.projectId, WA_FIXTURE.customer(1)],
    );
    expect(named.rows[0]?.name).toBe('Layla Hassan');
    expect(await count('contacts', c)).toBe(2);
  });
});

// ---- the headline test --------------------------------------------------------------------------------------------------

type Snapshot = {
  messages: string[];
  conversations: string[];
  contacts: string[];
  leads: string[];
  number: string;
};

/** The end state of a client with everything that varies per run (ids, the nonce, row order) taken out. */
async function snapshot(c: WaClient): Promise<Snapshot> {
  const strip = (s: string) => s.replaceAll(`wamid.F3B_${c.t.nonce}_`, 'wamid.F3B_');
  const q = async <T extends object>(sql: string): Promise<T[]> =>
    (await raw.query<T>(sql, [c.projectId])).rows;
  const messages = await q<{
    w: string;
    d: string;
    o: string;
    t: string;
    x: string | null;
    ts: Date;
    p: string;
  }>(
    `select m.wa_message_id as w, m.direction as d, m.origin as o, m.type as t, m.text as x, m.ts, ct.phone_e164 as p
     from wa_messages m join wa_conversations v on v.id = m.conversation_id join contacts ct on ct.id = v.contact_id
     where m.project_id = $1`,
  );
  const conversations = await q<{
    p: string;
    num: string;
    m: Date;
    i: Date | null;
    o: Date | null;
  }>(
    `select ct.phone_e164 as p, case when v.number_id = '${c.numberId}' then 'n1' else 'n2' end as num,
            v.last_message_at as m, v.last_inbound_at as i, v.last_outbound_at as o
     from wa_conversations v join contacts ct on ct.id = v.contact_id where v.project_id = $1`,
  );
  const contacts = await q<{ p: string; name: string | null }>(
    'select phone_e164 as p, name from contacts where project_id = $1',
  );
  const leads = await q<{ p: string; source: string; status: string }>(
    `select ct.phone_e164 as p, l.source, l.status from leads l join contacts ct on ct.id = l.contact_id where l.project_id = $1`,
  );
  const num = (
    await raw.query<{ sync_state: string; sync_pct: number }>(
      'select sync_state, sync_pct from wa_numbers where id = $1',
      [c.numberId],
    )
  ).rows[0];
  const iso = (d: Date | null) => d?.toISOString() ?? null;
  return {
    messages: messages
      .map((r) => JSON.stringify([strip(r.w), r.d, r.o, r.t, r.x, iso(r.ts), r.p]))
      .sort(),
    conversations: conversations
      .map((r) => JSON.stringify([r.p, r.num, iso(r.m), iso(r.i), iso(r.o)]))
      .sort(),
    contacts: contacts.map((r) => JSON.stringify([r.p, r.name])).sort(),
    // A lead's own id, time and external id depend on which live message arrived first; who has one does not.
    leads: leads.map((r) => JSON.stringify([r.p, r.source, r.status])).sort(),
    number: JSON.stringify([num?.sync_state, num?.sync_pct]),
  };
}

/** mulberry32: a small seeded generator, so a failing order can be replayed. */
function prng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const shuffled = <T>(items: T[], rand: () => number): T[] => {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j] as T, a[i] as T];
  }
  return a;
};

const REPLAY_SET = [
  'history-chunk-1',
  'history-chunk-2',
  'history-chunk-3',
  'history-media-followup',
  'messages-known-open', // shares a wamid with history chunk 2
  'messages-unknown',
  'messages-media',
  'echo-known',
  'echo-same-as-history', // shares a wamid with history chunk 1
  'state-sync-add-existing',
];

describe('idempotent shuffled replay (the headline test)', () => {
  // Random on every run and printed; to replay a failing order, paste its seed here.
  const seed = Math.floor(Math.random() * 2 ** 31);

  /** Delivers every fixture twice (the copy is a different row with the same content), then processes in `order`. */
  async function replay(
    order: 'natural' | ((ids: string[]) => string[]),
  ): Promise<{ c: WaClient; snap: Snapshot }> {
    const c = await newWaClient();
    const ids: string[] = [];
    for (const name of REPLAY_SET) {
      ids.push(await feed(name, c));
      ids.push(await feed(name, c)); // a second delivery of the same content
    }
    for (const id of order === 'natural' ? ids : order(ids)) await run(id);
    return { c, snap: await snapshot(c) };
  }

  it(`ends in the same state in 25 random orders as in one natural pass (seed ${seed})`, async () => {
    console.info(`shuffle seed ${seed}`);
    const rand = prng(seed);
    const natural = await replay('natural');

    // sanity: the natural pass really did what the plan says
    const byWamid = new Map(
      natural.snap.messages.map((m) => [JSON.parse(m)[0] as string, JSON.parse(m) as unknown[]]),
    );
    expect(byWamid.get('wamid.F3B_hist_2')?.[2]).toBe('app'); // history copy + echo: live evidence wins
    expect(byWamid.get('wamid.F3B_live_known_1')?.[2]).toBe('customer'); // history copy + live message
    expect(byWamid.get('wamid.F3B_hist_media_1')?.slice(3, 5)).toEqual([
      'image',
      'Before and after',
    ]);
    expect(natural.snap.number).toBe(JSON.stringify(['syncing', 100]));
    expect(natural.snap.leads).toEqual([]); // a chat is not a lead, live or history
    expect(natural.snap.contacts.some((x) => x.includes('Layla Hassan'))).toBe(true);

    for (let i = 0; i < 25; i++) {
      const r = await replay((ids) => shuffled(ids, rand));
      expect(r.snap, `random order #${i} (seed ${seed})`).toEqual(natural.snap);
    }
  }, 600_000);
});
