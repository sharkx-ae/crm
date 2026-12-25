import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../../src/app.ts';
import { getPool } from '../../src/db/index.ts';
import { parseKeyring, sealToken } from '../../src/lib/crypto/index.ts';
import { renderTemplate } from '../../src/lib/email/templates/index.ts';
import type { MetaEnv } from '../../src/lib/env.ts';
import { stopQueue } from '../../src/lib/queue/index.ts';
import { withSystem } from '../../src/lib/tenant/index.ts';
import { contacts } from '../../src/modules/contacts/schema.ts';
import { integrations, integrationTokens } from '../../src/modules/integrations/hub/schema.ts';
import { type ObjectHandler, processWebhookRow } from '../../src/modules/webhooks/index.ts';
import { setGraphFetch } from '../../src/modules/whatsapp/graph.ts';
import {
  healthNote,
  type WaHealth,
  whatsappHealth,
  whatsappRefresh,
} from '../../src/modules/whatsapp/health.ts';
import { processWhatsappPayload } from '../../src/modules/whatsapp/process.ts';
import { waConversations, waMessages, waNumbers } from '../../src/modules/whatsapp/schema.ts';
import { rawClient } from '../helpers/db.ts';
import { seedUser } from '../helpers/http.ts';
import { deliverFixture, newWaClient, type WaClient } from '../helpers/wa-client.ts';
import {
  graphFixture,
  metaTestEnv,
  TEST_APP_ID,
  TEST_APP_SECRET,
  TEST_ENC_KEY,
} from '../helpers/whatsapp.ts';

// F3b T10 (plan §9.3 "Health"). Hand-built fixtures only: nothing here was checked against real Meta.
const ALERT = 'alerts@example.com';
const DAY = 86_400_000;
const SENTINEL = new Date('2026-03-01T00:00:00.000Z');
const TOKEN1 = 'EAAFIXTUREWABA1TOKEN';
const TOKEN2 = 'EAAFIXTUREWABA2TOKEN';
const PLANTED_NAME = 'Noura Al Falasi';
const PLANTED_TEXT = 'Please call me about the villa on the marina';
const PLANTED_PHONE = '+971509998877';

const ring = parseKeyring(TEST_ENC_KEY);
const meta: MetaEnv = {
  appId: TEST_APP_ID,
  appSecret: TEST_APP_SECRET,
  graphVersion: 'v27.0',
  limited: false,
};
const enqueue = vi.fn(
  async (_name: string, _payload?: unknown, _opts?: { singletonKey?: string }) => 'job-1',
);
const raw = rawClient();
let app: FastifyInstance;
let manager: Awaited<ReturnType<typeof seedUser>>;

const handlers = new Map<string, ObjectHandler>([
  [
    'whatsapp_business_account',
    (payload, ctx) => processWhatsappPayload(payload, { ...ctx, enqueue: enqueue as never }),
  ],
]);

beforeAll(async () => {
  vi.stubEnv('ALERT_EMAIL', ALERT);
  await raw.connect();
  app = await buildApp(metaTestEnv(), { enqueue: enqueue as never });
  await app.ready();
  manager = await seedUser({ role: 'manager' });
});
afterEach(() => {
  setGraphFetch(undefined);
  enqueue.mockClear();
});
afterAll(async () => {
  await app.close();
  await stopQueue();
  await raw.end();
  await getPool().end();
});

const run = (id: string) => processWebhookRow(id, handlers);
const n = async (sql: string, params: unknown[]): Promise<number> =>
  Number((await raw.query<{ n: string }>(sql, params)).rows[0]?.n);

type NumberRow = {
  id: string;
  health: string;
  health_reason: string | null;
  health_at: Date | null;
  phone_e164: string;
};
const loadNumbers = async (projectId: string): Promise<NumberRow[]> =>
  (
    await raw.query<NumberRow>(
      `select id, health, health_reason, health_at, phone_e164
       from wa_numbers where project_id = $1`,
      [projectId],
    )
  ).rows;
const numberById = (rows: NumberRow[], id: string): NumberRow => {
  const row = rows.find((r) => r.id === id);
  if (!row) throw new Error('number missing');
  return row;
};
const iso = (v: Date | string | null): string | null => (v instanceof Date ? v.toISOString() : v);

type Sent = { to: string; template: string; locale: 'en' | 'ar' | 'fr'; data: unknown };
const sentMail = (): { job: Sent; key?: string }[] =>
  enqueue.mock.calls.flatMap((call) =>
    call[0] === 'email.send' ? [{ job: call[1] as Sent, key: call[2]?.singletonKey }] : [],
  );

const bells = (projectId: string, userId: string) =>
  n(
    `select count(*) as n from notifications
     where project_id = $1 and user_id = $2 and kind = 'connection_issue'`,
    [projectId, userId],
  );

type Ready = { c: WaClient; user: Awaited<ReturnType<typeof seedUser>>; integrationId: string };

async function ready(
  o: { mode?: 'live' | 'awaiting' | 'fixture'; tokens?: boolean } = {},
): Promise<Ready> {
  const c = await newWaClient();
  const user = await seedUser({ role: 'client', projectId: c.projectId });
  const integrationId = await withSystem(c.projectId, async (tx) => {
    const [row] = await tx
      .insert(integrations)
      .values({
        projectId: c.projectId,
        platform: 'whatsapp',
        status: 'connected',
        mode: o.mode ?? 'live',
      })
      .returning({ id: integrations.id });
    if (!row) throw new Error('integration insert failed');
    if (o.tokens !== false) {
      for (const [waba, plain] of [
        [c.t.waba1, TOKEN1],
        [c.t.waba2, TOKEN2],
      ] as const) {
        const sealed = sealToken(
          ring,
          plain,
          `integration_tokens:${c.projectId}:${row.id}:${waba}`,
        );
        await tx.insert(integrationTokens).values({
          projectId: c.projectId,
          integrationId: row.id,
          accountRef: waba,
          encValue: sealed.encValue,
          keyId: sealed.keyId,
        });
      }
    }
    await tx
      .update(waNumbers)
      .set({ healthAt: SENTINEL })
      .where(eq(waNumbers.projectId, c.projectId));
    return row.id;
  });
  return { c, user, integrationId };
}

async function plantChat(c: WaClient): Promise<void> {
  await withSystem(c.projectId, async (tx) => {
    const [contact] = await tx
      .insert(contacts)
      .values({ projectId: c.projectId, name: PLANTED_NAME, phoneE164: PLANTED_PHONE })
      .returning({ id: contacts.id });
    if (!contact) throw new Error('contact insert failed');
    const [conv] = await tx
      .insert(waConversations)
      .values({
        projectId: c.projectId,
        numberId: c.numberId,
        contactId: contact.id,
        lastMessageAt: new Date(),
      })
      .returning({ id: waConversations.id });
    if (!conv) throw new Error('conversation insert failed');
    await tx.insert(waMessages).values({
      projectId: c.projectId,
      conversationId: conv.id,
      waMessageId: `wamid.health.${randomUUID()}`,
      direction: 'in',
      origin: 'customer',
      type: 'text',
      text: PLANTED_TEXT,
      ts: new Date(),
    });
  });
}

const integrationOf = async (id: string) =>
  (
    await raw.query<{ status: string; note: string | null }>(
      'select status, note from integrations where id = $1',
      [id],
    )
  ).rows[0];

const audits = (projectId: string) =>
  raw.query<{
    actor_kind: string;
    actor_id: string | null;
    entity: string | null;
    entity_id: string | null;
    meta: { from: string; to: string; reason: string | null };
  }>(
    `select actor_kind, actor_id, entity, entity_id, meta from audit_log
     where project_id = $1 and action = 'wa_number.health_changed' order by at, id`,
    [projectId],
  );

function assertCleanMail(jobs: { job: Sent }[], rows: NumberRow[], projectId: string): void {
  const banned = [
    PLANTED_NAME,
    PLANTED_TEXT,
    PLANTED_PHONE,
    PLANTED_PHONE.slice(1),
    ...rows.flatMap((r) => [r.phone_e164, r.phone_e164.slice(1)]),
  ];
  for (const { job } of jobs) {
    expect(job.template).toBe('connection_issue');
    const out = renderTemplate('connection_issue', job.locale, job.data);
    const blob = `${out.subject}\n${out.text}\n${out.html}`;
    for (const secret of banned) expect(blob).not.toContain(secret);
    expect(blob).toContain(`/p/${projectId}/integrations`);
  }
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

type DebugBody = { data: { granular_scopes?: { scope?: string; target_ids?: string[] }[] } };
const debugOk = (wabaId: string): DebugBody => {
  const body = graphFixture<DebugBody>('debug-token');
  return {
    ...body,
    data: {
      ...body.data,
      granular_scopes: (body.data.granular_scopes ?? []).map((s) => ({
        ...s,
        target_ids: [wabaId],
      })),
    },
  };
};

/** Routes a stubbed Graph by path, and debug_token by the input_token query (one token per WABA). */
function installGraph(on: {
  debug: (token: string) => { status: number; body: unknown };
  phone?: (phoneNumberId: string) => { status: number; body: unknown };
}): string[] {
  const calls: string[] = [];
  setGraphFetch(async (url) => {
    const u = new URL(url);
    calls.push(u.pathname);
    if (u.pathname.endsWith('/debug_token')) {
      const res = on.debug(u.searchParams.get('input_token') ?? '');
      return json(res.body, res.status);
    }
    const id = decodeURIComponent(u.pathname.split('/').pop() ?? '');
    const res = on.phone?.(id) ?? { status: 200, body: graphFixture('phone-number-coex') };
    return json(res.body, res.status);
  });
  return calls;
}

const refresh = (live: Ready): Promise<WaHealth> =>
  whatsappRefresh(
    { projectId: live.c.projectId, integrationId: live.integrationId },
    { meta, ring, enqueue: enqueue as never },
  );

describe('account_update health (fixture-verified)', () => {
  it('marks one WABA for inactivity, alerts once, and a replay does not alert again', async () => {
    const live = await ready();
    await plantChat(live.c);
    const id = await deliverFixture(app, 'account-update-primary-inactivity', live.c);
    const out = await run(id);
    expect(out).toMatchObject({ status: 'processed', error: null, counts: { health_changed: 1 } });

    const rows = await loadNumbers(live.c.projectId);
    const n1 = numberById(rows, live.c.numberId);
    const n2 = numberById(rows, live.c.number2Id);
    expect(n1).toMatchObject({ health: 'needs_attention', health_reason: 'inactivity' });
    expect(iso(n1.health_at)).not.toBe(SENTINEL.toISOString());
    expect(n2).toMatchObject({ health: 'connected', health_reason: null });
    expect(iso(n2.health_at)).toBe(SENTINEL.toISOString());
    expect(await integrationOf(live.integrationId)).toEqual({
      status: 'needs_attention',
      note: healthNote('inactivity'),
    });

    const log = await audits(live.c.projectId);
    expect(log.rows).toEqual([
      {
        actor_kind: 'system',
        actor_id: null,
        entity: 'wa_number',
        entity_id: live.c.numberId,
        meta: { from: 'connected', to: 'needs_attention', reason: 'inactivity' },
      },
    ]);
    const feed = await raw.query<{ ref_id: string }>(
      `select ref_id from change_feed where project_id = $1 and kind = 'health'`,
      [live.c.projectId],
    );
    expect(feed.rows.map((r) => r.ref_id)).toEqual([live.integrationId]);
    expect(await bells(live.c.projectId, live.user.id)).toBe(1);
    expect(await bells(live.c.projectId, manager.id)).toBe(1);

    const mail = sentMail();
    expect(mail.map((m) => m.job.to)).toEqual([ALERT, live.user.email]);
    expect(mail.map((m) => m.job.data)).toEqual([
      {
        projectName: `Wa ${live.c.projectId}`,
        state: 'needs_attention',
        reasonKey: 'inactivity',
        reconnectUrlPath: `/p/${live.c.projectId}/integrations`,
      },
      {
        projectName: `Wa ${live.c.projectId}`,
        state: 'needs_attention',
        reasonKey: 'inactivity',
        reconnectUrlPath: `/p/${live.c.projectId}/integrations`,
      },
    ]);
    const at = n1.health_at;
    if (!at) throw new Error('expected a health time');
    expect(mail.map((m) => m.key)).toEqual([
      `conn:${live.c.numberId}:${at.getTime()}:0`,
      `conn:${live.c.numberId}:${at.getTime()}:1`,
    ]);
    assertCleanMail(mail, rows, live.c.projectId);

    enqueue.mockClear();
    const again = await run(await deliverFixture(app, 'account-update-primary-inactivity', live.c));
    expect(again.counts.health_changed).toBeUndefined();
    expect(await bells(live.c.projectId, live.user.id)).toBe(1);
    expect(sentMail()).toHaveLength(0);
    expect((await audits(live.c.projectId)).rows).toHaveLength(1);
    expect(
      await n(`select count(*) as n from change_feed where project_id = $1 and kind = 'health'`, [
        live.c.projectId,
      ]),
    ).toBe(1);
  });

  it('allows three worsenings an hour and records the fourth without another alert', async () => {
    const live = await ready();
    for (let i = 1; i <= 3; i++) {
      await run(await deliverFixture(app, 'account-update-primary-inactivity', live.c));
      expect(await bells(live.c.projectId, live.user.id)).toBe(i);
      expect(sentMail()).toHaveLength(i * 2);
      await run(await deliverFixture(app, 'account-update-reconnected', live.c));
      expect(sentMail()).toHaveLength(i * 2);
      expect(numberById(await loadNumbers(live.c.projectId), live.c.numberId).health).toBe(
        'connected',
      );
    }
    await run(await deliverFixture(app, 'account-update-primary-inactivity', live.c));
    const n1 = numberById(await loadNumbers(live.c.projectId), live.c.numberId);
    expect(n1).toMatchObject({ health: 'needs_attention', health_reason: 'inactivity' });
    expect(await bells(live.c.projectId, live.user.id)).toBe(3);
    expect(sentMail()).toHaveLength(6);
    expect((await audits(live.c.projectId)).rows).toHaveLength(7);
    expect(await integrationOf(live.integrationId)).toEqual({
      status: 'needs_attention',
      note: healthNote('inactivity'),
    });
  });

  it('ACCOUNT_RECONNECTED clears a recoverable reason and sends no email', async () => {
    const live = await ready();
    await run(await deliverFixture(app, 'account-update-primary-inactivity', live.c));
    expect(sentMail()).toHaveLength(2);
    enqueue.mockClear();
    await run(await deliverFixture(app, 'account-update-reconnected', live.c));
    const n1 = numberById(await loadNumbers(live.c.projectId), live.c.numberId);
    expect(n1).toMatchObject({ health: 'connected', health_reason: null });
    expect(await integrationOf(live.integrationId)).toEqual({ status: 'connected', note: null });
    expect(sentMail()).toHaveLength(0);
    expect(await bells(live.c.projectId, live.user.id)).toBe(1);
  });

  it('a milder event never softens a broken number', async () => {
    const live = await ready();
    await run(await deliverFixture(app, 'account-update-deleted', live.c));
    expect(sentMail()).toHaveLength(2);
    enqueue.mockClear();
    const out = await run(await deliverFixture(app, 'account-update-primary-inactivity', live.c));
    expect(out.counts.health_changed).toBeUndefined();
    expect(numberById(await loadNumbers(live.c.projectId), live.c.numberId)).toMatchObject({
      health: 'broken',
      health_reason: 'deleted',
    });
    expect(await integrationOf(live.integrationId)).toEqual({
      status: 'broken',
      note: healthNote('deleted'),
    });
    expect(sentMail()).toHaveLength(0);
    expect((await audits(live.c.projectId)).rows).toHaveLength(1);
  });

  it('DISABLED_UPDATE REINSTATE recovers a restriction and sends no email', async () => {
    const live = await ready();
    await run(await deliverFixture(app, 'account-update-disabled-update', live.c));
    expect(numberById(await loadNumbers(live.c.projectId), live.c.numberId)).toMatchObject({
      health: 'needs_attention',
      health_reason: 'restricted',
    });
    expect(sentMail()).toHaveLength(2);
    enqueue.mockClear();
    await run(await deliverFixture(app, 'account-update-disabled-reinstate', live.c));
    expect(numberById(await loadNumbers(live.c.projectId), live.c.numberId)).toMatchObject({
      health: 'connected',
      health_reason: null,
    });
    expect(await integrationOf(live.integrationId)).toEqual({ status: 'connected', note: null });
    expect(sentMail()).toHaveLength(0);
  });

  it('DISABLED_UPDATE REINSTATE does not clear inactivity', async () => {
    const live = await ready();
    await run(await deliverFixture(app, 'account-update-primary-inactivity', live.c));
    enqueue.mockClear();
    await run(await deliverFixture(app, 'account-update-disabled-reinstate', live.c));
    expect(numberById(await loadNumbers(live.c.projectId), live.c.numberId)).toMatchObject({
      health: 'needs_attention',
      health_reason: 'inactivity',
    });
    expect(await integrationOf(live.integrationId)).toEqual({
      status: 'needs_attention',
      note: healthNote('inactivity'),
    });
    expect(sentMail()).toHaveLength(0);
  });

  it('an unknown WABA is closed as unknown_waba and writes nothing', async () => {
    const live = await ready();
    const id = await deliverFixture(app, 'account-update-unknown-waba', live.c);
    const out = await run(id);
    expect(out).toMatchObject({ status: 'processed', error: 'unknown_waba' });
    expect(out.counts.unknown_waba).toBe(1);
    const rows = await loadNumbers(live.c.projectId);
    for (const row of rows) {
      expect(row).toMatchObject({ health: 'connected', health_reason: null });
      expect(iso(row.health_at)).toBe(SENTINEL.toISOString());
    }
    expect(await integrationOf(live.integrationId)).toEqual({ status: 'connected', note: null });
    expect((await audits(live.c.projectId)).rows).toHaveLength(0);
    expect(sentMail()).toHaveLength(0);
    const stored = await raw.query<{ project_id: string | null }>(
      'select project_id from webhook_events where id = $1',
      [id],
    );
    expect(stored.rows[0]?.project_id).toBeNull();
  });

  it('routes by waba_info when the entry id is a different account', async () => {
    const live = await ready();
    const out = await run(
      await deliverFixture(app, 'account-update-partner-removed-entry-differs', live.c),
    );
    expect(out).toMatchObject({ status: 'processed', error: null, counts: { health_changed: 1 } });
    const rows = await loadNumbers(live.c.projectId);
    expect(numberById(rows, live.c.numberId)).toMatchObject({
      health: 'needs_attention',
      health_reason: 'disconnected',
    });
    expect(iso(numberById(rows, live.c.number2Id).health_at)).toBe(SENTINEL.toISOString());
  });

  it('two clients sharing a WABA writes nothing and reports ambiguous_waba', async () => {
    const a = await ready();
    const b = await ready();
    await withSystem(b.c.projectId, (tx) =>
      tx.update(waNumbers).set({ wabaId: a.c.t.waba1 }).where(eq(waNumbers.id, b.c.numberId)),
    );
    const id = await deliverFixture(app, 'account-update-primary-inactivity', a.c);
    const out = await run(id);
    expect(out).toMatchObject({ status: 'processed', error: 'ambiguous_waba' });
    for (const live of [a, b]) {
      const rows = await loadNumbers(live.c.projectId);
      for (const row of rows) {
        expect(row.health).toBe('connected');
        expect(row.health_reason).toBeNull();
      }
      expect((await audits(live.c.projectId)).rows).toHaveLength(0);
      expect(await integrationOf(live.integrationId)).toEqual({ status: 'connected', note: null });
    }
    expect(sentMail()).toHaveLength(0);
    const stored = await raw.query<{ project_id: string | null; error: string | null }>(
      'select project_id, error from webhook_events where id = $1',
      [id],
    );
    expect(stored.rows[0]).toEqual({ project_id: null, error: 'ambiguous_waba' });
    const reported = await raw.query<{ context: { clients?: number }; message: string }>(
      `select context, message from error_log
       where fingerprint = 'wa.health:ambiguous_waba' order by created_at desc limit 1`,
    );
    expect(reported.rows[0]?.context.clients).toBe(2);
    expect(reported.rows[0]?.message).not.toMatch(/\+\d|\d{8,}/);
  });
});

describe('whatsappRefresh (fixture-verified Graph stub)', () => {
  it('a lost WABA permission breaks only that number, keeps its chats, and the hub takes the worst', async () => {
    const live = await ready();
    await plantChat(live.c);
    const calls = installGraph({
      debug: (token) =>
        token === TOKEN1
          ? { status: 200, body: graphFixture('debug-token-lost-waba') }
          : { status: 200, body: debugOk(live.c.t.waba2) },
    });
    const health = await refresh(live);
    expect(health).toEqual({ status: 'broken', note: healthNote('permission_removed') });
    const rows = await loadNumbers(live.c.projectId);
    expect(numberById(rows, live.c.numberId)).toMatchObject({
      health: 'broken',
      health_reason: 'permission_removed',
    });
    const n2 = numberById(rows, live.c.number2Id);
    expect(n2).toMatchObject({ health: 'connected', health_reason: null });
    expect(iso(n2.health_at)).toBe(SENTINEL.toISOString());
    expect(await integrationOf(live.integrationId)).toEqual({
      status: 'broken',
      note: healthNote('permission_removed'),
    });
    expect(
      await n('select count(*) as n from wa_messages where project_id = $1', [live.c.projectId]),
    ).toBe(1);
    expect(
      await n('select count(*) as n from wa_conversations where number_id = $1', [live.c.numberId]),
    ).toBe(1);
    const text = await raw.query<{ text: string }>(
      'select text from wa_messages where project_id = $1',
      [live.c.projectId],
    );
    expect(text.rows[0]?.text).toBe(PLANTED_TEXT);
    expect(calls.some((p) => p.endsWith(`/${live.c.t.phoneNumberId1}`))).toBe(false);
    expect(calls.some((p) => p.endsWith(`/${live.c.t.phoneNumberId2}`))).toBe(true);
  });

  it.each([
    ['error-token-190', 400, 'token_rejected'],
    ['error-permission-200', 400, 'permission_removed'],
  ] as const)(
    '%s (HTTP %s) marks WABA 1 %s and leaves WABA 2 alone',
    async (fixture, status, reason) => {
      const live = await ready();
      installGraph({
        debug: (token) =>
          token === TOKEN1
            ? { status, body: graphFixture(fixture) }
            : { status: 200, body: debugOk(live.c.t.waba2) },
      });
      expect(await refresh(live)).toEqual({ status: 'broken', note: healthNote(reason) });
      const rows = await loadNumbers(live.c.projectId);
      expect(numberById(rows, live.c.numberId)).toMatchObject({
        health: 'broken',
        health_reason: reason,
      });
      expect(iso(numberById(rows, live.c.number2Id).health_at)).toBe(SENTINEL.toISOString());
    },
  );

  it('a probe that confirms the permission clears permission_removed, and only that reason', async () => {
    const live = await ready();
    await raw.query(
      `update wa_numbers set health = 'broken', health_reason = case when id = $2 then 'permission_removed' else 'deleted' end
       where project_id = $1`,
      [live.c.projectId, live.c.numberId],
    );
    installGraph({
      debug: (token) => ({
        status: 200,
        body: debugOk(token === TOKEN1 ? live.c.t.waba1 : live.c.t.waba2),
      }),
    });
    await refresh(live);
    const rows = await loadNumbers(live.c.projectId);
    expect(numberById(rows, live.c.numberId)).toMatchObject({
      health: 'connected',
      health_reason: null,
    });
    expect(numberById(rows, live.c.number2Id)).toMatchObject({
      health: 'broken',
      health_reason: 'deleted',
    });
  });

  it('an unconfirmed permission never clears permission_removed, and a lost messaging permission sets it', async () => {
    const live = await ready();
    const down = { status: 503, body: graphFixture('error-500') };
    const setRemoved = () =>
      raw.query(
        `update wa_numbers set health = 'broken', health_reason = 'permission_removed' where id = $1`,
        [live.c.numberId],
      );
    const first = async () =>
      numberById(await loadNumbers(live.c.projectId), live.c.numberId).health_reason;
    await setRemoved();
    installGraph({ debug: () => down }); // the token check failed, the number itself answers
    await refresh(live);
    expect(await first()).toBe('permission_removed');

    await raw.query(
      `update wa_numbers set health = 'connected', health_reason = null where id = $1`,
      [live.c.numberId],
    );
    installGraph({
      debug: (token) => {
        const body = debugOk(token === TOKEN1 ? live.c.t.waba1 : live.c.t.waba2);
        if (token === TOKEN1)
          body.data.granular_scopes = (body.data.granular_scopes ?? []).filter(
            (s) => s.scope !== 'whatsapp_business_messaging',
          );
        return { status: 200, body };
      },
    });
    await refresh(live);
    expect(await first()).toBe('permission_removed');
  });

  it('a token that cannot be opened marks that WABA broken and still probes the other', async () => {
    const live = await ready();
    await raw.query(
      `update integration_tokens set enc_value = 'not-a-token' where integration_id = $1 and account_ref = $2`,
      [live.integrationId, live.c.t.waba1],
    );
    const calls = installGraph({
      debug: (token) => ({
        status: 200,
        body: debugOk(token === TOKEN2 ? live.c.t.waba2 : 'nope'),
      }),
    });
    expect(await refresh(live)).toEqual({ status: 'broken', note: healthNote('token_rejected') });
    const rows = await loadNumbers(live.c.projectId);
    expect(numberById(rows, live.c.numberId)).toMatchObject({
      health: 'broken',
      health_reason: 'token_rejected',
    });
    expect(numberById(rows, live.c.number2Id)).toMatchObject({
      health: 'connected',
      health_reason: null,
    });
    expect(calls.some((p) => p.endsWith(`/${live.c.t.phoneNumberId2}`))).toBe(true);
    expect(calls.some((p) => p.endsWith(`/${live.c.t.phoneNumberId1}`))).toBe(false);
  });

  it('a 503 from Graph changes nothing', async () => {
    const live = await ready();
    const down = { status: 503, body: graphFixture('error-500') };
    const calls = installGraph({ debug: () => down, phone: () => down });
    expect(await refresh(live)).toEqual({ status: 'connected' });
    expect(calls.length).toBeGreaterThan(0);
    for (const row of await loadNumbers(live.c.projectId)) {
      expect(row).toMatchObject({ health: 'connected', health_reason: null });
      expect(iso(row.health_at)).toBe(SENTINEL.toISOString());
    }
    expect(await integrationOf(live.integrationId)).toEqual({ status: 'connected', note: null });
    expect(sentMail()).toHaveLength(0);
  });

  it('a number that left the Business app needs attention, and only that number', async () => {
    const live = await ready();
    installGraph({
      debug: (token) => ({
        status: 200,
        body: debugOk(token === TOKEN1 ? live.c.t.waba1 : live.c.t.waba2),
      }),
      phone: (id) => ({
        status: 200,
        body: graphFixture(
          id === live.c.t.phoneNumberId1 ? 'phone-number-not-on-app' : 'phone-number-coex',
        ),
      }),
    });
    expect(await refresh(live)).toEqual({
      status: 'needs_attention',
      note: healthNote('disconnected'),
    });
    const rows = await loadNumbers(live.c.projectId);
    expect(numberById(rows, live.c.numberId)).toMatchObject({
      health: 'needs_attention',
      health_reason: 'disconnected',
    });
    expect(numberById(rows, live.c.number2Id)).toMatchObject({
      health: 'connected',
      health_reason: null,
    });
    expect(iso(numberById(rows, live.c.number2Id).health_at)).toBe(SENTINEL.toISOString());
  });

  it('a probe answer without is_on_biz_app is unknown and changes nothing', async () => {
    const live = await ready();
    installGraph({
      debug: (token) => ({
        status: 200,
        body: debugOk(token === TOKEN1 ? live.c.t.waba1 : live.c.t.waba2),
      }),
      phone: (id) => ({ status: 200, body: { id } }),
    });
    expect(await refresh(live)).toEqual({ status: 'connected' });
    for (const row of await loadNumbers(live.c.projectId)) {
      expect(row).toMatchObject({ health: 'connected', health_reason: null });
      expect(iso(row.health_at)).toBe(SENTINEL.toISOString());
    }
    expect(sentMail()).toHaveLength(0);
  });

  it('does not call Graph when there is no token or the mode is not live', async () => {
    const calls: string[] = [];
    setGraphFetch(async (url) => {
      calls.push(url);
      throw new Error('Graph must not be called');
    });
    const bare = await ready({ tokens: false });
    const parked = await ready({ mode: 'awaiting' });
    expect(await refresh(bare)).toEqual({ status: 'connected' });
    expect(await refresh(parked)).toEqual({ status: 'connected' });
    expect(calls).toEqual([]);
    for (const live of [bare, parked]) {
      for (const row of await loadNumbers(live.c.projectId)) {
        expect(iso(row.health_at)).toBe(SENTINEL.toISOString());
      }
    }
  });
});

describe('whatsappHealth token expiry (no Graph)', () => {
  it('within 7 days needs attention, and a past expiry is broken, without writing the row', async () => {
    const live = await ready();
    const calls: string[] = [];
    setGraphFetch(async (url) => {
      calls.push(url);
      throw new Error('Graph must not be called');
    });
    const now = new Date('2026-06-15T12:00:00.000Z');
    const ref = { projectId: live.c.projectId, integrationId: live.integrationId };
    const setExpiry = (at: Date) =>
      raw.query('update integration_tokens set expires_at = $1 where integration_id = $2', [
        at,
        live.integrationId,
      ]);

    await setExpiry(new Date(now.getTime() + 7 * DAY));
    expect(await whatsappHealth(ref, now)).toEqual({
      status: 'needs_attention',
      note: healthNote('token_expiring'),
    });
    await setExpiry(new Date(now.getTime() + 7 * DAY + 1));
    expect(await whatsappHealth(ref, now)).toEqual({ status: 'connected' });
    await setExpiry(new Date(now.getTime() - 1));
    expect(await whatsappHealth(ref, now)).toEqual({
      status: 'broken',
      note: healthNote('token_expired'),
    });
    expect(calls).toEqual([]);
    expect(await integrationOf(live.integrationId)).toEqual({ status: 'connected', note: null });
    for (const row of await loadNumbers(live.c.projectId)) {
      expect(row.health).toBe('connected');
    }
  });
});
