import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../../src/app.ts';
import { getPool } from '../../src/db/index.ts';
import { stopQueue } from '../../src/lib/queue/index.ts';
import { withSystem } from '../../src/lib/tenant/index.ts';
import { pipelineStages } from '../../src/modules/pipeline/schema.ts';
import { projects } from '../../src/modules/projects/schema.ts';
import {
  externalIdOf,
  type ObjectHandler,
  processWebhookRow,
} from '../../src/modules/webhooks/index.ts';
import { HEARTBEAT_MS } from '../../src/modules/webhooks/process.ts';
import { webhookEvents } from '../../src/modules/webhooks/schema.ts';
import { processWhatsappPayload } from '../../src/modules/whatsapp/process.ts';
import { recordMessageTx } from '../../src/modules/whatsapp/record-message.ts';
import { waNumbers } from '../../src/modules/whatsapp/schema.ts';
import { rawClient } from '../helpers/db.ts';
import {
  type FixtureTargets,
  metaTestEnv,
  sign,
  WA_FIXTURE,
  waFixture,
} from '../helpers/whatsapp.ts';

// F3b T6 (plan §9.3 "Webhook rows"): a signed delivery goes through the F3a route into webhook_events, then the worker's
// row processor handles it. Everything is hand-built fixtures; nothing here was checked against real Meta.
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

const digits = (n: number) => String(Math.floor(10 ** (n - 1) + Math.random() * 9 * 10 ** (n - 1)));

type Client = {
  projectId: string;
  t: Required<FixtureTargets>;
  numberId: string;
  number2Id: string;
};

/** A fresh client with two numbers on two WABAs, and the fixture ids retargeted to them (no key is shared across tests). */
async function newClient(): Promise<Client> {
  const projectId = randomUUID();
  const t = {
    nonce: randomUUID().slice(0, 8),
    waba1: `1${digits(14)}`,
    waba2: `1${digits(14)}`,
    phoneNumberId1: `2${digits(14)}`,
    phoneNumberId2: `2${digits(14)}`,
  };
  const ids = await withSystem(projectId, async (tx) => {
    await tx.insert(projects).values({ id: projectId, name: `Proc ${projectId}`, city: 'Dubai' });
    await tx.insert(pipelineStages).values([{ projectId, name: 'New', position: 1 }]);
    return tx
      .insert(waNumbers)
      .values([
        {
          projectId,
          phoneE164: `+9714${digits(8)}`,
          phoneNumberId: t.phoneNumberId1,
          wabaId: t.waba1,
        },
        {
          projectId,
          phoneE164: `+9714${digits(8)}`,
          phoneNumberId: t.phoneNumberId2,
          wabaId: t.waba2,
        },
      ])
      .returning({ id: waNumbers.id });
  });
  return { projectId, t, numberId: ids[0]?.id ?? '', number2Id: ids[1]?.id ?? '' };
}

/** Adds a unique key so a fixture with fixed bytes is never a duplicate delivery. */
const unique = (buf: Buffer): Buffer => {
  const json = JSON.parse(buf.toString('utf8')) as Record<string, unknown>;
  return Buffer.from(JSON.stringify({ ...json, _n: randomUUID() }));
};

async function deliverBody(body: Buffer): Promise<string> {
  const res = await app.inject({
    method: 'POST',
    url: '/webhooks/meta',
    payload: body,
    headers: { 'content-type': 'application/json', 'x-hub-signature-256': sign(body) },
  });
  expect(res.statusCode).toBe(200);
  const [row] = await withSystem(null, (tx) =>
    tx
      .select({ id: webhookEvents.id })
      .from(webhookEvents)
      .where(eq(webhookEvents.externalId, externalIdOf(body))),
  );
  if (!row) throw new Error('the delivery stored no row');
  return row.id;
}
const deliver = (name: string, c: Client) => deliverBody(unique(waFixture(name, c.t)));

type Row = {
  processed_at: Date | null;
  claimed_at: Date | null;
  project_id: string | null;
  error: string | null;
};
const rowState = async (id: string): Promise<Row> =>
  (
    await raw.query<Row>(
      'select processed_at, claimed_at, project_id, error from webhook_events where id = $1',
      [id],
    )
  ).rows[0] as Row;
const n = async (sql: string, params: unknown[]): Promise<number> =>
  Number((await raw.query<{ n: string }>(sql, params)).rows[0]?.n);
const messages = (c: Client) =>
  n('select count(*) as n from wa_messages where project_id = $1', [c.projectId]);
const contacts = (c: Client) =>
  n('select count(*) as n from contacts where project_id = $1', [c.projectId]);
const leadsOf = (c: Client) =>
  n('select count(*) as n from leads where project_id = $1', [c.projectId]);
const run = (id: string) => processWebhookRow(id, handlers);

describe('webhook.process: live messages and echoes', () => {
  it('route -> stored row -> worker: a message from an unknown customer becomes contact, conversation and message, and no lead', async () => {
    const c = await newClient();
    const id = await deliver('messages-unknown', c);
    expect(enqueue).toHaveBeenCalledWith(
      'webhook.process',
      { webhookEventId: id },
      expect.anything(),
    );
    const before = await rowState(id);
    expect(before.processed_at).toBeNull();

    const out = await run(id);
    expect(out).toMatchObject({ status: 'processed', error: null, counts: { messages_new: 1 } });
    const after = await rowState(id);
    expect(after.processed_at).not.toBeNull();
    expect(after.claimed_at).toBeNull();
    expect(after.project_id).toBe(c.projectId);
    expect(after.error).toBeNull();
    expect(await contacts(c)).toBe(1);
    expect(await leadsOf(c)).toBe(0);
    expect(await messages(c)).toBe(1);
    const msg = (
      await raw.query<{ text: string; direction: string; origin: string }>(
        'select text, direction, origin from wa_messages where project_id = $1',
        [c.projectId],
      )
    ).rows[0];
    expect(msg).toEqual({
      text: 'Hello, I would like a price list',
      direction: 'in',
      origin: 'customer',
    });
  });

  it('an echo from the Business app is an outbound message on the same chat and creates no lead', async () => {
    const c = await newClient();
    await run(await deliver('messages-known-open', c)); // customer 1 writes: conversation, no lead
    const out = await run(await deliver('echo-known', c));
    expect(out.counts).toMatchObject({ messages_new: 1 });
    expect(await leadsOf(c)).toBe(0);
    expect(await messages(c)).toBe(2);
    const conv = (
      await raw.query<{ i: Date; o: Date }>(
        'select last_inbound_at as i, last_outbound_at as o from wa_conversations where project_id = $1',
        [c.projectId],
      )
    ).rows;
    expect(conv).toHaveLength(1);
    expect(conv[0]?.o.getTime()).toBeGreaterThan(conv[0]?.i.getTime() ?? 0);
  });

  it('a business-first echo to a number we never saw creates contact and conversation, no lead', async () => {
    const c = await newClient();
    await run(await deliver('echo-unknown-number', c));
    expect(await contacts(c)).toBe(1);
    expect(await leadsOf(c)).toBe(0);
    expect(await messages(c)).toBe(1);
  });

  it('routes by phone_number_id: the second number gets its own conversation for the same customer', async () => {
    const c = await newClient();
    await run(await deliver('messages-known-open', c));
    await run(await deliver('messages-two-numbers-same-customer', c));
    expect(await contacts(c)).toBe(1);
    expect(await leadsOf(c)).toBe(0);
    const convs = (
      await raw.query<{ number_id: string }>(
        'select number_id from wa_conversations where project_id = $1',
        [c.projectId],
      )
    ).rows.map((r) => r.number_id);
    expect(convs.sort()).toEqual([c.numberId, c.number2Id].sort());
  });

  it('stores a media caption and an unknown kind as typed placeholders', async () => {
    const c = await newClient();
    await run(await deliver('messages-media', c));
    await run(await deliver('messages-unknown-type', c));
    const rows = (
      await raw.query<{ type: string; text: string | null }>(
        'select type, text from wa_messages where project_id = $1 order by type',
        [c.projectId],
      )
    ).rows;
    expect(rows).toEqual([
      { type: 'image', text: 'My passport photo' },
      { type: 'other', text: null },
    ]);
  });

  it.each(['messages-statuses', 'messages-reaction', 'messages-edit-revoke'])(
    '%s is closed cleanly and stores nothing (ignored, Q6)',
    async (name) => {
      const c = await newClient();
      const id = await deliver(name, c);
      const out = await run(id);
      expect(out.error).toBeNull();
      expect(await messages(c)).toBe(0);
      expect((await rowState(id)).processed_at).not.toBeNull();
    },
  );

  it('a message without a phone is skipped and counted in the row error, nothing is created', async () => {
    const c = await newClient();
    const id = await deliver('messages-no-phone', c);
    const out = await run(id);
    expect(out.error).toBe('skipped_items:1');
    expect((await rowState(id)).error).toBe('skipped_items:1');
    expect(await messages(c)).toBe(0);
    expect(await contacts(c)).toBe(0);
  });
});

describe('webhook.process: rows that cannot be handled are closed with a reason, never thrown', () => {
  it('an unknown number creates nothing (no contact, lead, conversation or message) and says so', async () => {
    const c = await newClient();
    const id = await deliver('unknown-number', c);
    const out = await run(id);
    expect(out.error).toBe('unknown_number');
    const row = await rowState(id);
    expect(row.processed_at).not.toBeNull();
    expect(row.project_id).toBeNull();
    expect(
      await n('select count(*) as n from wa_messages where wa_message_id like $1', [
        `wamid.F3B_${c.t.nonce}_%`,
      ]),
    ).toBe(0);
    expect(await contacts(c)).toBe(0);
  });

  it('another object (a Facebook page) is closed with object_not_handled', async () => {
    const c = await newClient();
    const id = await deliver('object-page', c);
    expect((await run(id)).error).toBe('object_not_handled:page');
    expect((await rowState(id)).error).toBe('object_not_handled:page');
  });

  it('a signed body that is not an envelope is closed as bad_envelope', async () => {
    const c = await newClient();
    const id = await deliver('bad-envelope', c);
    expect((await run(id)).error).toBe('bad_envelope');
  });

  it('a field nobody handles is closed cleanly', async () => {
    const c = await newClient();
    const id = await deliver('unknown-field', c);
    const out = await run(id);
    expect(out.error).toBeNull();
    expect(out.counts).toEqual({ ignored_message_template_status_update: 1 });
  });

  it('a row that was pruned is reported as missing', async () => {
    expect((await run(randomUUID())).status).toBe('missing');
  });
});

describe('webhook.process: lease and retry safety', () => {
  it('a second delivery of a processed row does nothing', async () => {
    const c = await newClient();
    const id = await deliver('messages-unknown', c);
    await run(id);
    const again = await run(id);
    expect(again.status).toBe('skipped_processed');
    expect(await messages(c)).toBe(1);
    expect(await leadsOf(c)).toBe(0);
  });

  it('two workers on one row produce one set of messages', async () => {
    const c = await newClient();
    const id = await deliver('messages-unknown', c);
    const [a, b] = await Promise.all([run(id), run(id)]);
    expect([a.status, b.status].filter((s) => s === 'processed')).toHaveLength(1);
    expect(await messages(c)).toBe(1);
    expect(await leadsOf(c)).toBe(0);
  });

  it('a live lease blocks, an expired one (a crash) is reclaimed', async () => {
    const c = await newClient();
    const id = await deliver('messages-unknown', c);
    await raw.query(
      `update webhook_events set claimed_at = now() - interval '1 minute' where id = $1`,
      [id],
    );
    expect((await run(id)).status).toBe('skipped_claimed');
    expect(await messages(c)).toBe(0);
    await raw.query(
      `update webhook_events set claimed_at = now() - interval '20 minutes' where id = $1`,
      [id],
    );
    expect((await run(id)).status).toBe('processed');
    expect(await messages(c)).toBe(1);
  });

  it('a failing handler releases the lease and rethrows, so the retry proceeds', async () => {
    const c = await newClient();
    const id = await deliver('messages-unknown', c);
    const failing = new Map<string, ObjectHandler>([
      [
        'whatsapp_business_account',
        async () => {
          throw new Error('database went away');
        },
      ],
    ]);
    await expect(processWebhookRow(id, failing)).rejects.toThrow('database went away');
    const row = await rowState(id);
    expect(row.claimed_at).toBeNull();
    expect(row.processed_at).toBeNull();
    expect((await run(id)).status).toBe('processed');
    expect(await messages(c)).toBe(1);
  });

  it('a 1000-change delivery commits per unit: a failing unit leaves the earlier ones, and the retry finishes with duplicates', async () => {
    const c = await newClient();
    const changes = Array.from({ length: 1000 }, (_, i) => ({
      field: 'messages',
      value: {
        messaging_product: 'whatsapp',
        metadata: {
          display_phone_number: WA_FIXTURE.business1,
          phone_number_id: c.t.phoneNumberId1,
        },
        contacts: [{ profile: { name: 'Batch Customer' }, wa_id: '971500000001' }],
        messages: [
          {
            from: '971500000001',
            id: `wamid.F3B_${c.t.nonce}_batch_${i}`,
            timestamp: String(1780000000 + i),
            type: 'text',
            text: { body: `message ${i}` },
          },
        ],
      },
    }));
    const id = await deliverBody(
      Buffer.from(
        JSON.stringify({
          object: 'whatsapp_business_account',
          entry: [{ id: c.t.waba1, changes }],
        }),
      ),
    );

    type RecordFn = typeof recordMessageTx;
    let calls = 0;
    const claimedAt: (number | undefined)[] = [];
    const realNow = Date.now;
    let extra = 0;
    const nowSpy = vi.spyOn(Date, 'now').mockImplementation(() => realNow() + extra);
    const flaky = (failAt: number | null): Map<string, ObjectHandler> =>
      new Map([
        [
          'whatsapp_business_account',
          (payload, ctx) =>
            processWhatsappPayload(payload, {
              ...ctx,
              record: (async (...args: Parameters<RecordFn>) => {
                calls++;
                // The lease refreshes at most once a minute, after the unit's heartbeat. Jump the clock on the
                // message before the second sample so that heartbeat writes, then the next message can see it.
                if (calls === 59) extra = HEARTBEAT_MS + 1;
                if (calls === 1 || calls === 60) {
                  claimedAt.push((await rowState(id)).claimed_at?.getTime());
                }
                if (failAt !== null && calls === failAt) throw new Error('unit failed');
                return recordMessageTx(...args);
              }) as RecordFn,
            }),
        ],
      ]);

    try {
      await expect(processWebhookRow(id, flaky(500))).rejects.toThrow('unit failed');
    } finally {
      nowSpy.mockRestore();
    }
    expect(await messages(c)).toBe(499);
    const mid = await rowState(id);
    expect(mid.processed_at).toBeNull();
    expect(mid.claimed_at).toBeNull();
    // the lease was extended while the row ran
    expect(claimedAt[1] ?? 0).toBeGreaterThan(claimedAt[0] ?? Number.POSITIVE_INFINITY);

    const out = await processWebhookRow(id, flaky(null));
    expect(out.status).toBe('processed');
    expect(out.error).toBeNull();
    expect(out.counts).toMatchObject({ messages_duplicate: 499, messages_new: 501 });
    expect(await messages(c)).toBe(1000);
    expect(await leadsOf(c)).toBe(0);
    expect((await rowState(id)).processed_at).not.toBeNull();
  }, 240_000);
});
