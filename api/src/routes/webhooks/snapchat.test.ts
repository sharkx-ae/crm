import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import pg from 'pg';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { rawClient, seedWorld, type World } from '../../../tests/helpers/db.ts';
import { polledCfg } from '../../../tests/helpers/polled-world.ts';
import { metaTestEnv, TEST_ENC_KEY } from '../../../tests/helpers/whatsapp.ts';
import { buildApp } from '../../app.ts';
import { getPool } from '../../db/index.ts';
import { parseKeyring } from '../../lib/crypto/index.ts';
import { withSystem } from '../../lib/tenant/index.ts';
import { putToken } from '../../modules/integrations/connect/store.ts';
import { integrations } from '../../modules/integrations/hub/schema.ts';
import { snapchatProcessEvent } from '../../modules/integrations/snapchat/process.ts';
import {
  SIGNATURE_HEADER,
  signSnapchatBody,
  TIMESTAMP_HEADER,
  webhookRef,
} from '../../modules/integrations/snapchat/webhook.ts';
import { leadForms, leads } from '../../modules/leads/schema.ts';
import { webhookEvents } from '../../modules/webhooks/schema.ts';

// F9b: POST /webhooks/snapchat. Verify the per-form signature, store the raw event, queue, answer 200.
const SECRET = 'snap-route-hmac-fixture-do-not-leak';
const FORM = 'f1e57a00-0000-4000-8000-0000000000aa';
const enqueue = vi.fn(async () => 'job-1');
const ring = parseKeyring(TEST_ENC_KEY);
let on: FastifyInstance;
let off: FastifyInstance;
let w: World;

beforeAll(async () => {
  w = await seedWorld();
  off = await buildApp(metaTestEnv(), { enqueue: enqueue as never });
  on = await buildApp(
    metaTestEnv({
      SNAPCHAT_CLIENT_ID: 'snapchat-client-id-test',
      SNAPCHAT_CLIENT_SECRET: 'snapchat-secret-for-tests',
    }),
    { enqueue: enqueue as never },
  );
  await Promise.all([on.ready(), off.ready()]);
  const raw = rawClient();
  await raw.connect();
  try {
    await raw.query('delete from lead_forms where external_form_id = $1', [`snapchat:${FORM}`]);
  } finally {
    await raw.end();
  }
  await withSystem(w.a.projectId, async (tx) => {
    const [row] = await tx
      .insert(integrations)
      .values({
        projectId: w.a.projectId,
        platform: 'snapchat',
        status: 'connected',
        mode: 'fixture',
      })
      .returning();
    if (!row) throw new Error('no integration');
    await putToken(tx, ring, {
      projectId: w.a.projectId,
      integrationId: row.id,
      accountRef: webhookRef(FORM),
      value: SECRET,
      expiresAt: null,
    });
    await tx.insert(leadForms).values({
      projectId: w.a.projectId,
      integrationId: row.id,
      externalFormId: `snapchat:${FORM}`,
      name: 'Villa enquiries',
      mapping: { FULL_NAME: 'name', EMAIL: 'email' },
    });
  });
});
afterEach(() => enqueue.mockClear());
afterAll(async () => {
  await withSystem(w.a.projectId, (tx) =>
    tx.delete(leadForms).where(eq(leadForms.externalFormId, `snapchat:${FORM}`)),
  );
  await Promise.all([on.close(), off.close()]);
  await getPool().end();
});

const fresh = () =>
  JSON.stringify({
    form_id: FORM,
    lead_id: randomUUID(),
    first_name: 'Lina',
    last_name: 'Nasser',
    email: 'lina@example.test',
    nonce: randomUUID(),
  });
const deliver = (
  app: FastifyInstance,
  payload: string,
  headers: Record<string, string> = {},
  ip = '203.0.113.120',
) =>
  app.inject({
    method: 'POST',
    url: '/webhooks/snapchat',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': ip, ...headers },
    payload,
  });
const signed = (payload: string) => {
  const s = signSnapchatBody(SECRET, payload, '1740506902');
  return { [SIGNATURE_HEADER]: s.signature, [TIMESTAMP_HEADER]: s.timestamp };
};
const rows = () =>
  withSystem(null, (tx) =>
    tx.select().from(webhookEvents).where(eq(webhookEvents.provider, 'snapchat')),
  );

/** SQL text issued while `run` is in flight. Used to prove an unknown form does not scan `projects`. */
async function sqlDuring(run: () => Promise<unknown>): Promise<string[]> {
  const seen: string[] = [];
  const proto = pg.Client.prototype as unknown as {
    query: (this: unknown, ...args: unknown[]) => unknown;
  };
  const orig = proto.query;
  proto.query = function (this: unknown, ...args: unknown[]) {
    const first = args[0];
    seen.push(
      typeof first === 'string'
        ? first
        : first && typeof first === 'object' && 'text' in first
          ? String((first as { text: unknown }).text)
          : '',
    );
    return orig.apply(this, args);
  };
  try {
    await run();
    return seen;
  } finally {
    proto.query = orig;
  }
}

describe('POST /webhooks/snapchat', () => {
  it('answers 404 while the Snapchat credentials are unset, and stores nothing', async () => {
    const before = (await rows()).length;
    const payload = fresh();
    const res = await deliver(off, payload, signed(payload));
    expect(res.statusCode).toBe(404);
    expect((await rows()).length).toBe(before);
    expect(enqueue).not.toHaveBeenCalled();
  });

  it('a missing, tampered or wrong-secret signature is 401 and stores nothing', async () => {
    const before = (await rows()).length;
    const payload = fresh();
    const good = signed(payload);
    const cases: Record<string, string>[] = [
      {},
      { [TIMESTAMP_HEADER]: good[TIMESTAMP_HEADER] as string },
      { [SIGNATURE_HEADER]: 'deadbeef', [TIMESTAMP_HEADER]: good[TIMESTAMP_HEADER] as string },
      {
        [SIGNATURE_HEADER]: signSnapchatBody('another-secret-entirely', payload, '1740506902')
          .signature,
        [TIMESTAMP_HEADER]: '1740506902',
      },
      signed(`${payload} `),
    ];
    for (const headers of cases) {
      const res = await deliver(on, payload, headers, '203.0.113.121');
      expect(res.statusCode, JSON.stringify(headers)).toBe(401);
    }
    expect((await rows()).length).toBe(before);
    expect(enqueue).not.toHaveBeenCalled();
  });

  it('a signed body that is not an object, or has no form id, is refused too', async () => {
    const before = (await rows()).length;
    for (const payload of ['[1,2]', '"text"', 'not json', '{"lead_id":"x"}']) {
      const res = await deliver(on, payload, signed(payload), '203.0.113.122');
      expect(res.statusCode, payload).toBe(401);
    }
    expect((await rows()).length).toBe(before);
  });

  it('a queue failure is 500 and the row stays stored, so Snap can retry', async () => {
    enqueue.mockRejectedValueOnce(new Error('queue down'));
    const payload = fresh();
    const res = await deliver(on, payload, signed(payload), '203.0.113.125');
    expect(res.statusCode).toBe(500);
    const row = (await rows()).find(
      (r) => (r.payload as { nonce?: string }).nonce === JSON.parse(payload).nonce,
    );
    expect(row?.processedAt).toBeNull();
    expect(enqueue).toHaveBeenCalledTimes(1);
  });

  it('a valid delivery is stored raw, queued once, and answered 200', async () => {
    const payload = fresh();
    const before = (await rows()).length;
    const res = await deliver(on, payload, signed(payload));
    expect(res.statusCode).toBe(200);
    const stored = await rows();
    expect(stored.length).toBe(before + 1);
    const row = stored.find(
      (r) => (r.payload as { nonce?: string }).nonce === JSON.parse(payload).nonce,
    );
    expect(row?.processedAt).toBeNull();
    expect(row?.projectId).toBeNull();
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
    await deliver(on, payload, signed(payload));
    expect(enqueue).toHaveBeenCalledTimes(1);
    enqueue.mockClear();
    await withSystem(null, (tx) =>
      tx
        .update(webhookEvents)
        .set({ processedAt: new Date() })
        .where(eq(webhookEvents.id, first[0]?.id as string)),
    );
    await deliver(on, payload, signed(payload));
    expect(enqueue).not.toHaveBeenCalled();
    expect(
      (await rows()).filter(
        (r) => (r.payload as { nonce?: string }).nonce === JSON.parse(payload).nonce,
      ),
    ).toHaveLength(1);
  });

  it('after 20 bad signatures from one address the next request is 429, even a valid one', async () => {
    const ip = '203.0.113.177';
    const payload = fresh();
    for (let i = 0; i < 20; i++) {
      expect((await deliver(on, payload, { [SIGNATURE_HEADER]: 'bad' }, ip)).statusCode).toBe(401);
    }
    const blocked = await deliver(on, payload, signed(payload), ip);
    expect(blocked.statusCode).toBe(429);
    expect(blocked.json().error.code).toBe('RATE_LIMITED');
    const other = await deliver(on, payload, signed(payload), '203.0.113.178');
    expect(other.statusCode).toBe(200);
  });

  it('an unknown form is one lead_forms read, not a project scan, and stores nothing', async () => {
    const before = (await rows()).length;
    const payload = JSON.stringify({
      form_id: randomUUID(),
      lead_id: randomUUID(),
      first_name: 'Noor',
    });
    const signedUnknown = signSnapchatBody(SECRET, payload, '1740506902');
    let status = 0;
    const queries = await sqlDuring(async () => {
      status = (
        await deliver(
          on,
          payload,
          {
            [SIGNATURE_HEADER]: signedUnknown.signature,
            [TIMESTAMP_HEADER]: signedUnknown.timestamp,
          },
          '203.0.113.182',
        )
      ).statusCode;
    });
    expect(status).toBe(401);
    expect(queries.filter((q) => /from\s+"?lead_forms"?/i.test(q))).toHaveLength(1);
    expect(queries.filter((q) => /from\s+"?projects"?/i.test(q))).toHaveLength(0);
    expect((await rows()).length).toBe(before);
    expect(enqueue).not.toHaveBeenCalled();
  });

  it('unknown form, no secret and a bad signature are the same 401 and the same token read', async () => {
    const before = (await rows()).length;
    const bare = 'f3000000-0000-4000-8000-0000000000cc';
    const [integration] = await withSystem(w.a.projectId, (tx) =>
      tx
        .select()
        .from(integrations)
        .where(
          and(eq(integrations.projectId, w.a.projectId), eq(integrations.platform, 'snapchat')),
        ),
    );
    if (!integration) throw new Error('no integration');
    await withSystem(w.a.projectId, (tx) =>
      tx.insert(leadForms).values({
        projectId: w.a.projectId,
        integrationId: integration.id,
        externalFormId: `snapchat:${bare}`,
        name: 'No secret',
        mapping: {},
      }),
    );
    try {
      const known = fresh();
      const unknown = JSON.stringify({ form_id: randomUUID(), lead_id: randomUUID() });
      const noSecret = JSON.stringify({ form_id: bare, lead_id: randomUUID() });
      const wrong = signSnapchatBody('another-secret-entirely', known, '1740506902');
      const cases: { payload: string; headers: Record<string, string> }[] = [
        { payload: unknown, headers: signed(unknown) },
        { payload: noSecret, headers: signed(noSecret) },
        {
          payload: known,
          headers: { [SIGNATURE_HEADER]: wrong.signature, [TIMESTAMP_HEADER]: wrong.timestamp },
        },
      ];
      const bodies: string[] = [];
      const tokenReads: number[] = [];
      const formReads: number[] = [];
      for (const [i, one] of cases.entries()) {
        let status = 0;
        let body = '';
        const queries = await sqlDuring(async () => {
          const res = await deliver(on, one.payload, one.headers, `203.0.113.${190 + i}`);
          status = res.statusCode;
          body = res.body;
        });
        expect(status).toBe(401);
        bodies.push(body);
        tokenReads.push(queries.filter((q) => /integration_tokens/i.test(q)).length);
        formReads.push(queries.filter((q) => /from\s+"?lead_forms"?/i.test(q)).length);
      }
      expect(new Set(bodies).size).toBe(1);
      expect(JSON.parse(bodies[0] ?? '{}')).toEqual({ error: { code: 'UNAUTHENTICATED' } });
      expect(tokenReads).toEqual([tokenReads[0], tokenReads[0], tokenReads[0]]);
      expect(tokenReads[0]).toBeGreaterThan(0);
      expect(formReads).toEqual([1, 1, 1]);
      expect((await rows()).length).toBe(before);
      expect(enqueue).not.toHaveBeenCalled();
    } finally {
      await withSystem(w.a.projectId, (tx) =>
        tx.delete(leadForms).where(eq(leadForms.externalFormId, `snapchat:${bare}`)),
      );
    }
  });

  it('a known form with a wrong signature and an unknown form are the same 401', async () => {
    const before = (await rows()).length;
    const known = fresh();
    const unknown = JSON.stringify({ form_id: randomUUID(), lead_id: randomUUID() });
    const wrong = signSnapchatBody('another-secret-entirely', known, '1740506902');
    const unknownSigned = signSnapchatBody(SECRET, unknown, '1740506902');
    for (const [payload, headers] of [
      [known, { [SIGNATURE_HEADER]: wrong.signature, [TIMESTAMP_HEADER]: wrong.timestamp }],
      [
        unknown,
        {
          [SIGNATURE_HEADER]: unknownSigned.signature,
          [TIMESTAMP_HEADER]: unknownSigned.timestamp,
        },
      ],
    ] as const) {
      const res = await deliver(on, payload, headers, '203.0.113.183');
      expect(res.statusCode).toBe(401);
    }
    expect((await rows()).length).toBe(before);
  });

  it("a body for form B signed with form A's secret is 401", async () => {
    const formB = 'f2000000-0000-4000-8000-0000000000bb';
    const secretB = 'snap-route-hmac-form-b-do-not-leak';
    const [integration] = await withSystem(w.a.projectId, (tx) =>
      tx
        .select()
        .from(integrations)
        .where(
          and(eq(integrations.projectId, w.a.projectId), eq(integrations.platform, 'snapchat')),
        ),
    );
    if (!integration) throw new Error('no integration');
    await withSystem(w.a.projectId, async (tx) => {
      await putToken(tx, ring, {
        projectId: w.a.projectId,
        integrationId: integration.id,
        accountRef: webhookRef(formB),
        value: secretB,
        expiresAt: null,
      });
      await tx.insert(leadForms).values({
        projectId: w.a.projectId,
        integrationId: integration.id,
        externalFormId: `snapchat:${formB}`,
        name: 'Form B',
        mapping: {},
      });
    });
    try {
      const before = (await rows()).length;
      const payload = JSON.stringify({ form_id: formB, lead_id: randomUUID(), first_name: 'Hana' });
      const forged = signSnapchatBody(SECRET, payload, '1740506902');
      const res = await deliver(
        on,
        payload,
        { [SIGNATURE_HEADER]: forged.signature, [TIMESTAMP_HEADER]: forged.timestamp },
        '203.0.113.184',
      );
      expect(res.statusCode).toBe(401);
      expect((await rows()).length).toBe(before);
    } finally {
      await withSystem(w.a.projectId, (tx) =>
        tx.delete(leadForms).where(eq(leadForms.externalFormId, `snapchat:${formB}`)),
      );
    }
  });

  it('a years-old timestamp is accepted, and replaying that delivery makes one person', async () => {
    const payload = JSON.stringify({
      ...JSON.parse(fresh()),
      email: 'replay.old@example.test',
    });
    const old = signSnapchatBody(SECRET, payload, '1000000000');
    const headers = { [SIGNATURE_HEADER]: old.signature, [TIMESTAMP_HEADER]: old.timestamp };
    expect((await deliver(on, payload, headers, '203.0.113.187')).statusCode).toBe(200);
    expect((await deliver(on, payload, headers, '203.0.113.187')).statusCode).toBe(200);
    const leadId = JSON.parse(payload).lead_id as string;
    const matched = (await rows()).filter(
      (r) => (r.payload as { lead_id?: string }).lead_id === leadId,
    );
    expect(matched).toHaveLength(1);
    const ev = { id: matched[0]?.id ?? '', payload: matched[0]?.payload, projectId: null };
    const quiet = { warn() {} };
    expect(await snapchatProcessEvent(ev, polledCfg, quiet)).toEqual({ note: null });
    expect(await snapchatProcessEvent(ev, polledCfg, quiet)).toEqual({ note: null });
    const found = await withSystem(w.a.projectId, (tx) =>
      tx.select().from(leads).where(eq(leads.externalId, leadId)),
    );
    expect(found).toHaveLength(1);
  });

  it('a non-numeric or missing timestamp is 401, and the same valid bytes twice are one row and one lead', async () => {
    const before = (await rows()).length;
    const badTime = fresh();
    const stamped = signSnapchatBody(SECRET, badTime, '17ab');
    expect(
      (
        await deliver(
          on,
          badTime,
          { [SIGNATURE_HEADER]: stamped.signature, [TIMESTAMP_HEADER]: '17ab' },
          '203.0.113.185',
        )
      ).statusCode,
    ).toBe(401);
    expect(
      (await deliver(on, badTime, { [SIGNATURE_HEADER]: stamped.signature }, '203.0.113.185'))
        .statusCode,
    ).toBe(401);
    expect((await rows()).length).toBe(before);

    const payload = fresh();
    const headers = signed(payload);
    expect((await deliver(on, payload, headers, '203.0.113.186')).statusCode).toBe(200);
    expect((await deliver(on, payload, headers, '203.0.113.186')).statusCode).toBe(200);
    const leadId = JSON.parse(payload).lead_id as string;
    const matched = (await rows()).filter(
      (r) => (r.payload as { lead_id?: string }).lead_id === leadId,
    );
    expect(matched).toHaveLength(1);
    const ev = {
      id: matched[0]?.id ?? '',
      payload: matched[0]?.payload,
      projectId: null,
    };
    const quiet = { warn() {} };
    expect(await snapchatProcessEvent(ev, polledCfg, quiet)).toEqual({ note: null });
    expect(await snapchatProcessEvent(ev, polledCfg, quiet)).toEqual({ note: null });
    const found = await withSystem(w.a.projectId, (tx) =>
      tx.select().from(leads).where(eq(leads.externalId, leadId)),
    );
    expect(found).toHaveLength(1);
  });

  it('nothing in the stored row or a response carries the secret or the signature', async () => {
    const payload = fresh();
    const headers = signed(payload);
    const res = await deliver(on, payload, headers, '203.0.113.124');
    const stored = JSON.stringify(await rows());
    for (const text of [res.body, stored]) {
      expect(text).not.toContain(SECRET);
      expect(text).not.toContain(headers[SIGNATURE_HEADER] as string);
    }
  });
});
