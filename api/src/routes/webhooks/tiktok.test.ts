import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { metaTestEnv } from '../../../tests/helpers/whatsapp.ts';
import { buildApp } from '../../app.ts';
import { getPool } from '../../db/index.ts';
import { withSystem } from '../../lib/tenant/index.ts';
import { SIGNATURE_HEADER, signTiktokBody } from '../../modules/integrations/tiktok/webhook.ts';
import { webhookEvents } from '../../modules/webhooks/schema.ts';

// F9a T5: POST /webhooks/tiktok. Verify the signature, store the raw event, queue, answer 200. Real routes and database.
const SECRET = 'tiktok-secret-for-tests';
const body = readFileSync(
  join(import.meta.dirname, '../../../tests/fixtures/tiktok/webhook-lead.json'),
  'utf8',
);
const enqueue = vi.fn(async () => 'job-1');
let on: FastifyInstance;
let off: FastifyInstance;

beforeAll(async () => {
  off = await buildApp(metaTestEnv(), { enqueue: enqueue as never });
  on = await buildApp(metaTestEnv({ TIKTOK_APP_ID: '7000000000000', TIKTOK_APP_SECRET: SECRET }), {
    enqueue: enqueue as never,
  });
  await Promise.all([on.ready(), off.ready()]);
});
afterEach(() => enqueue.mockClear());
afterAll(async () => {
  await Promise.all([on.close(), off.close()]);
  await getPool().end();
});

/** Bytes TikTok never sent before, so no row from an earlier run collides. */
const fresh = () => JSON.stringify({ ...JSON.parse(body), nonce: randomUUID() });
const deliver = (
  app: FastifyInstance,
  payload: string,
  headers: Record<string, string> = {},
  ip = '203.0.113.10',
) =>
  app.inject({
    method: 'POST',
    url: '/webhooks/tiktok',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': ip, ...headers },
    payload,
  });
const signed = (payload: string) => ({ [SIGNATURE_HEADER]: signTiktokBody(SECRET, payload) });
const rows = () =>
  withSystem(null, (tx) =>
    tx.select().from(webhookEvents).where(eq(webhookEvents.provider, 'tiktok')),
  );

describe('POST /webhooks/tiktok', () => {
  it('answers 404 while the TikTok credentials are unset, and stores nothing', async () => {
    const before = (await rows()).length;
    const payload = fresh();
    const res = await deliver(off, payload, signed(payload));
    expect(res.statusCode).toBe(404);
    expect((await rows()).length).toBe(before);
    expect(enqueue).not.toHaveBeenCalled();
  });

  it('a missing, wrong or stale-secret signature is 401 and stores nothing', async () => {
    const before = (await rows()).length;
    const payload = fresh();
    const cases: Record<string, string>[] = [
      {},
      { [SIGNATURE_HEADER]: 'garbage' },
      { [SIGNATURE_HEADER]: 't=1700000000,s=deadbeef' },
      { [SIGNATURE_HEADER]: signTiktokBody('another-secret-entirely', payload) },
      { [SIGNATURE_HEADER]: signTiktokBody(SECRET, `${payload} `) }, // signed other bytes
    ];
    for (const headers of cases) {
      const res = await deliver(on, payload, headers, '203.0.113.11');
      expect(res.statusCode, JSON.stringify(headers)).toBe(401);
    }
    expect((await rows()).length).toBe(before);
    expect(enqueue).not.toHaveBeenCalled();
  });

  it('a signed body that is not a JSON object is refused too', async () => {
    const before = (await rows()).length;
    for (const payload of ['[1,2]', '"text"', 'not json']) {
      const res = await deliver(on, payload, signed(payload), '203.0.113.12');
      expect(res.statusCode, payload).toBe(401);
    }
    expect((await rows()).length).toBe(before);
  });

  it('a valid delivery is stored raw, queued once for the worker, and answered 200', async () => {
    const payload = fresh();
    const before = (await rows()).length;
    const res = await deliver(on, payload, signed(payload));
    expect(res.statusCode).toBe(200);
    const stored = await rows();
    expect(stored.length).toBe(before + 1);
    const row = stored.find(
      (r) => (r.payload as { nonce?: string }).nonce === JSON.parse(payload).nonce,
    );
    expect(row).toBeDefined();
    expect(row?.processedAt).toBeNull();
    expect(row?.projectId).toBeNull(); // the processor routes by form id
    expect(enqueue).toHaveBeenCalledTimes(1);
    expect(enqueue).toHaveBeenCalledWith(
      'webhook.process',
      { webhookEventId: row?.id },
      { singletonKey: row?.id },
    );
  });

  it('the same delivery again is one row; it is queued again only while it is not processed', async () => {
    const payload = fresh();
    await deliver(on, payload, signed(payload));
    const first = (await rows()).filter(
      (r) => (r.payload as { nonce?: string }).nonce === JSON.parse(payload).nonce,
    );
    expect(first).toHaveLength(1);
    enqueue.mockClear();

    await deliver(on, payload, signed(payload)); // retry before the worker ran: re-queued (the key dedupes in pg-boss)
    expect(enqueue).toHaveBeenCalledTimes(1);
    enqueue.mockClear();

    await withSystem(null, (tx) =>
      tx
        .update(webhookEvents)
        .set({ processedAt: new Date() })
        .where(eq(webhookEvents.id, first[0]?.id as string)),
    );
    await deliver(on, payload, signed(payload)); // already processed: nothing to queue
    expect(enqueue).not.toHaveBeenCalled();
    const again = (await rows()).filter(
      (r) => (r.payload as { nonce?: string }).nonce === JSON.parse(payload).nonce,
    );
    expect(again).toHaveLength(1);
  });

  it('a queue failure answers 500 so TikTok retries; the raw event is already stored', async () => {
    const failing = await buildApp(
      metaTestEnv({ TIKTOK_APP_ID: '7000000000000', TIKTOK_APP_SECRET: SECRET }),
      {
        enqueue: vi.fn(async () => {
          throw new Error('queue down');
        }) as never,
      },
    );
    await failing.ready();
    try {
      const payload = fresh();
      const res = await deliver(failing, payload, signed(payload), '203.0.113.13');
      expect(res.statusCode).toBe(500);
      const stored = (await rows()).filter(
        (r) => (r.payload as { nonce?: string }).nonce === JSON.parse(payload).nonce,
      );
      expect(stored).toHaveLength(1);
    } finally {
      await failing.close();
    }
  });

  it('after 20 bad signatures from one address the next request is 429, even a valid one; another address is not affected', async () => {
    const ip = '203.0.113.99';
    const payload = fresh();
    for (let i = 0; i < 20; i++) {
      expect((await deliver(on, payload, { [SIGNATURE_HEADER]: 'bad' }, ip)).statusCode).toBe(401);
    }
    const blocked = await deliver(on, payload, signed(payload), ip);
    expect(blocked.statusCode).toBe(429);
    expect(blocked.json().error.code).toBe('RATE_LIMITED');
    const other = await deliver(on, payload, signed(payload), '203.0.113.98');
    expect(other.statusCode).toBe(200);
  });

  it('strips changes before storing and still dedupes the same raw bytes', async () => {
    const payload = JSON.stringify({
      object: 1,
      entry: [
        {
          id: '7300000000000000888',
          page_id: '7200000000000000001',
          changes: [{ field: 'Email', value: 'stored-should-not-see@example.test' }],
        },
      ],
      nonce: randomUUID(),
    });
    const nonce = (JSON.parse(payload) as { nonce: string }).nonce;
    const first = await deliver(on, payload, signed(payload), '203.0.113.21');
    expect(first.statusCode).toBe(200);
    const stored = (await rows()).filter((r) => (r.payload as { nonce?: string }).nonce === nonce);
    expect(stored).toHaveLength(1);
    const text = JSON.stringify(stored[0]?.payload);
    expect(text).not.toContain('changes');
    expect(text).not.toContain('stored-should-not-see@example.test');
    expect(text).toContain('7300000000000000888');
    const second = await deliver(on, payload, signed(payload), '203.0.113.21');
    expect(second.statusCode).toBe(200);
    expect(
      (await rows()).filter((r) => (r.payload as { nonce?: string }).nonce === nonce),
    ).toHaveLength(1);
  });

  it('nothing in the stored row or a response carries the secret or the signature', async () => {
    const payload = fresh();
    const headers = signed(payload);
    const res = await deliver(on, payload, headers, '203.0.113.14');
    const stored = JSON.stringify(await rows());
    for (const text of [res.body, stored]) {
      expect(text).not.toContain(SECRET);
      expect(text).not.toContain(headers[SIGNATURE_HEADER] as string);
    }
  });
});
