import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { answers, fakeMeta } from '../../../tests/fixtures/meta-capi/responses.ts';
import { rawClient } from '../../../tests/helpers/db.ts';
import { getPool } from '../../db/index.ts';
import { type Keyring, parseKeyring } from '../../lib/crypto/index.ts';
import { withSystem } from '../../lib/tenant/index.ts';
import { runJob } from '../../worker/run-job.ts';
import { ensureIntegration, putToken } from '../integrations/connect/store.ts';
import { changeStatus } from '../leads/status.ts';
import { GraphError, setGraphFetch } from '../whatsapp/graph.ts';
import { classify } from './meta-capi.ts';
import { MAX_ATTEMPTS, sendConversion } from './send.ts';

// F11a: the `conversion.send` handler against the real test database and a fake Meta (hand-built fixtures).
// Every phone, email, id and token below is fake.

const db = rawClient();
const ring: Keyring = parseKeyring(`k1:${Buffer.alloc(32, 7).toString('base64')}`);
const TOKEN = 'EAAFAKE-dataset-token-A-0123456789';
const PHONE = '+971500000041';
const EMAIL = 'fake.person@example.test';
const deps = (o: { retryCount?: number; testEventCode?: string; now?: () => Date } = {}) => ({
  capi: { graphVersion: 'v27.0', appSecret: 'fake-app-secret-123' },
  ring,
  retryCount: 0,
  // Pinned: rows are created 2026-11-01, and a row older than 7 days now ends as failed (event_too_old).
  now: () => new Date('2026-11-02T10:00:00Z'),
  ...o,
});

beforeAll(async () => {
  await db.connect();
});
afterEach(() => {
  setGraphFetch(undefined);
  vi.restoreAllMocks();
});
afterAll(async () => {
  await db.end();
  await getPool().end();
});

type Case = {
  projectId: string;
  leadId: string;
  eventId: string;
};

/** A client with one lead and one pending Meta row; options switch off one ingredient at a time. */
async function makeCase(
  o: {
    dataset?: { id: string; token: string } | null;
    mapping?: { enabled: boolean; metaEvent: string | null } | null;
    isTest?: boolean;
    phone?: string | null;
    email?: string | null;
    source?: 'meta' | 'website';
    externalId?: string | null;
    attribution?: Record<string, string>;
    platform?: 'meta' | 'google';
    createdAt?: string;
  } = {},
): Promise<Case> {
  const projectId = randomUUID();
  await db.query('insert into projects (id, name) values ($1, $2)', [
    projectId,
    `F11a ${projectId}`,
  ]);
  const phone = o.phone === undefined ? PHONE : o.phone;
  const email = o.email === undefined ? EMAIL : o.email;
  const contact = await db.query(
    'insert into contacts (project_id, name, phone_e164, email) values ($1,$2,$3,$4) returning id',
    [projectId, 'Fake Person', phone, email],
  );
  const lead = await db.query(
    'insert into leads (project_id, contact_id, source, external_id, attribution, is_test, status, status_seq) values ($1,$2,$3,$4,$5,$6,$7,1) returning id',
    [
      projectId,
      contact.rows[0].id,
      o.source ?? 'website',
      o.externalId ?? null,
      JSON.stringify(o.attribution ?? {}),
      o.isTest ?? false,
      'mql',
    ],
  );
  const mapping = o.mapping === undefined ? { enabled: true, metaEvent: 'Lead' } : o.mapping;
  if (mapping) {
    await db.query(
      'insert into conversion_mappings (project_id, status, meta_event, enabled) values ($1,$2,$3,$4)',
      [projectId, 'mql', mapping.metaEvent, mapping.enabled],
    );
  }
  const ev = await db.query(
    "insert into conversion_events (project_id, lead_id, status, status_seq, platform, created_at) values ($1,$2,'mql',1,$3,$4) returning id",
    [projectId, lead.rows[0].id, o.platform ?? 'meta', o.createdAt ?? '2026-11-01T10:00:00Z'],
  );
  const dataset = o.dataset === undefined ? { id: '555000111222', token: TOKEN } : o.dataset;
  if (dataset) await setDataset(projectId, dataset.id, dataset.token);
  return { projectId, leadId: lead.rows[0].id, eventId: ev.rows[0].id };
}

async function setDataset(projectId: string, datasetId: string, token: string) {
  await withSystem(projectId, async (tx) => {
    const row = await ensureIntegration(tx, projectId, 'meta_capi', 'live');
    await putToken(tx, ring, {
      projectId,
      integrationId: row.id,
      accountRef: datasetId,
      value: token,
      expiresAt: null,
    });
  });
}

const row = async (id: string) =>
  (
    await db.query(
      'select state, attempts, last_error, sent_at, last_attempt_at from conversion_events where id = $1',
      [id],
    )
  ).rows[0] as {
    state: string;
    attempts: number;
    last_error: string | null;
    sent_at: Date | null;
    last_attempt_at: Date | null;
  };
const send = (c: Case, d = deps()) =>
  sendConversion({ conversionEventId: c.eventId, projectId: c.projectId }, d);

describe('a pending row', () => {
  it('becomes exactly one send with the verified payload, then sent', async () => {
    const c = await makeCase({
      source: 'meta',
      externalId: '555000999888777',
      attribution: { fbclid: 'IwAR-fake' },
    });
    const meta = fakeMeta([answers.success]);
    setGraphFetch(meta.fetch);
    const at = new Date('2026-11-02T12:00:00Z');
    const out = await send(c, deps({ testEventCode: 'TEST12345', now: () => at }));
    expect(out.result).toBe('sent');
    expect(meta.calls).toHaveLength(1);
    const call = meta.calls[0];
    expect(call?.url).toContain('/v27.0/555000111222/events?appsecret_proof=');
    expect(call?.headers.authorization).toBe(`Bearer ${TOKEN}`);
    const body = call?.body as {
      data: Record<string, unknown>[];
      test_event_code: string;
    };
    expect(body.test_event_code).toBe('TEST12345');
    expect(body.data[0]).toMatchObject({
      event_name: 'Lead',
      event_id: c.eventId,
      event_time: 1_793_527_200, // the row's created_at (the status change), not the send time
      action_source: 'system_generated',
      custom_data: { event_source: 'crm', lead_event_source: 'SharkX CRM' },
      user_data: { lead_id: '555000999888777' },
    });
    const ud = body.data[0]?.user_data as Record<string, unknown>;
    expect(ud.em).toHaveLength(1);
    expect(ud.ph).toHaveLength(1);
    expect(String(ud.fbc)).toMatch(/^fb\.1\.\d+\.IwAR-fake$/);
    expect(JSON.stringify(body)).not.toContain(PHONE);
    expect(JSON.stringify(body)).not.toContain(EMAIL);
    const r = await row(c.eventId);
    expect(r).toMatchObject({ state: 'sent', attempts: 1, last_error: null });
    expect(r.sent_at?.toISOString()).toBe(at.toISOString());
  });

  it('is sent once when the job is replayed', async () => {
    const c = await makeCase();
    const meta = fakeMeta([answers.success]);
    setGraphFetch(meta.fetch);
    await send(c);
    expect((await send(c)).result).toBe('final');
    expect(meta.calls).toHaveLength(1);
  });

  it('is sent once when two workers pick it up together', async () => {
    const c = await makeCase();
    const gate = Promise.withResolvers<void>();
    const calls: string[] = [];
    setGraphFetch(async (url) => {
      calls.push(url);
      await gate.promise; // the first worker holds the row while the second one looks
      return new Response(JSON.stringify(answers.success.body), { status: 200 });
    });
    const first = send(c);
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    // First worker holds the in_flight lease during HTTP; second run must retry (not complete as busy).
    await expect(send(c)).rejects.toThrow('conversion_in_flight');
    gate.resolve();
    expect((await first).result).toBe('sent');
    expect(calls).toHaveLength(1);
  });

  it('never sends a google row to Meta (its mapping has no Google conversion action: skipped)', async () => {
    const c = await makeCase({ platform: 'google' });
    const meta = fakeMeta([answers.success]);
    setGraphFetch(meta.fetch);
    expect((await send(c)).result).toBe('skipped');
    expect(meta.calls).toHaveLength(0);
    expect((await row(c.eventId)).state).toBe('skipped');
  });
});

describe('retries and failures', () => {
  it('retries a 5xx and succeeds the second time', async () => {
    const c = await makeCase();
    setGraphFetch(fakeMeta([answers.serverError, answers.success]).fetch);
    await expect(send(c)).rejects.toBeInstanceOf(GraphError);
    expect(await row(c.eventId)).toMatchObject({
      state: 'retrying',
      attempts: 1,
      last_error: 'http_500',
    });
    expect((await send(c, deps({ retryCount: 1 }))).result).toBe('sent');
    expect(await row(c.eventId)).toMatchObject({ state: 'sent', attempts: 2, last_error: null });
  });

  it.each([
    ['429', answers.tooMany],
    ['a timeout', answers.timeout],
  ])('retries %s', async (_n, a) => {
    const c = await makeCase();
    setGraphFetch(fakeMeta([a]).fetch);
    await expect(send(c)).rejects.toBeInstanceOf(GraphError);
    expect((await row(c.eventId)).state).toBe('retrying');
  });

  it.each([
    ['400 bad parameter', answers.badParameter, 'http_400_code_100'],
    ['401 bad token', answers.badToken, 'http_401_code_190'],
  ])('fails %s without a retry', async (_n, a, code) => {
    const c = await makeCase();
    const meta = fakeMeta([a]);
    setGraphFetch(meta.fetch);
    expect((await send(c)).result).toBe('failed'); // resolves: pg-boss must not retry
    expect(await row(c.eventId)).toMatchObject({ state: 'failed', attempts: 1, last_error: code });
    expect(meta.calls).toHaveLength(1);
  });

  it('after the last attempt the row is failed and one alert is reported, with nothing personal in it', async () => {
    const c = await makeCase();
    setGraphFetch(fakeMeta([answers.serverError]).fetch);
    const before = await db.query(
      "select count(*)::int n from error_log where fingerprint = 'job:conversion.send:outbox'",
    );
    const handler = runJob(
      'conversion.send',
      async (data, job) => {
        await sendConversion(data, deps({ retryCount: job.retryCount }));
      },
      { tag: () => 'outbox' },
    );
    await expect(
      handler([
        {
          id: randomUUID(),
          retryCount: 8,
          retryLimit: 8,
          data: { conversionEventId: c.eventId, projectId: c.projectId },
        } as never,
      ]),
    ).rejects.toBeInstanceOf(GraphError);
    expect(await row(c.eventId)).toMatchObject({
      state: 'failed',
      attempts: 1,
      last_error: 'http_500',
    });
    const after = await db.query(
      "select message, context from error_log where fingerprint = 'job:conversion.send:outbox'",
    );
    expect(after.rows.length - before.rows[0].n).toBe(1);
    const text = JSON.stringify(after.rows);
    for (const secret of [PHONE, EMAIL, TOKEN, 'Fake Person']) expect(text).not.toContain(secret);
  });

  it('gives up on a row that already used every attempt (a swept job restarts pg-boss counting)', async () => {
    const c = await makeCase();
    await db.query('update conversion_events set state = $2, attempts = $3 where id = $1', [
      c.eventId,
      'retrying',
      MAX_ATTEMPTS,
    ]);
    const meta = fakeMeta([answers.success]);
    setGraphFetch(meta.fetch);
    expect((await send(c)).result).toBe('failed');
    expect(meta.calls).toHaveLength(0);
    expect((await row(c.eventId)).last_error).toBe('attempts_exhausted');
  });
});

describe('skips are final', () => {
  const cases: [string, Parameters<typeof makeCase>[0], string][] = [
    ['a test lead', { isTest: true }, 'test lead'],
    ['a lead with no usable identifier', { phone: null, email: null }, 'no identifier'],
    ['a client with no dataset', { dataset: null }, 'no dataset'],
    [
      'a mapping disabled after the row was created',
      { mapping: { enabled: false, metaEvent: 'Lead' } },
      'mapping disabled',
    ],
    [
      'a mapping with no Meta event',
      { mapping: { enabled: true, metaEvent: null } },
      'mapping disabled',
    ],
  ];
  it.each(cases)('%s', async (_n, opts, reason) => {
    const c = await makeCase(opts);
    const meta = fakeMeta([answers.success]);
    setGraphFetch(meta.fetch);
    expect(await send(c)).toEqual({ result: 'skipped', reason });
    expect(await row(c.eventId)).toMatchObject({
      state: 'skipped',
      last_error: reason,
      attempts: 0,
    });
    // replay: still skipped, still nothing sent
    expect((await send(c)).result).toBe('final');
    expect(meta.calls).toHaveLength(0);
  });
});

describe('tenants', () => {
  it("never uses client A's dataset or token for a lead of client B", async () => {
    const a = await makeCase({
      dataset: { id: '555000111111', token: 'EAAFAKE-token-of-client-A-01234567' },
    });
    const b = await makeCase({ dataset: null });
    const meta = fakeMeta([answers.success]);
    setGraphFetch(meta.fetch);
    expect((await send(b)).result).toBe('skipped'); // B has no dataset of its own
    expect(meta.calls).toHaveLength(0);
    await send(a);
    expect(meta.calls[0]?.url).toContain('/555000111111/events');
    expect(meta.calls[0]?.headers.authorization).toBe('Bearer EAAFAKE-token-of-client-A-01234567');
  });

  it("cannot open another client's row: it is not visible under this project", async () => {
    const a = await makeCase();
    const b = await makeCase();
    const meta = fakeMeta([answers.success]);
    setGraphFetch(meta.fetch);
    const out = await sendConversion(
      { conversionEventId: b.eventId, projectId: a.projectId },
      deps(),
    );
    expect(out.result).toBe('busy');
    expect(meta.calls).toHaveLength(0);
    expect((await row(b.eventId)).state).toBe('pending');
  });

  it('a dataset token copied to another client does not open (sealed to its own row)', async () => {
    const a = await makeCase();
    const b = await makeCase({ dataset: null });
    const enc = await db.query(
      'select enc_value, key_id from integration_tokens where project_id = $1',
      [a.projectId],
    );
    const bi = await withSystem(b.projectId, (tx) =>
      ensureIntegration(tx, b.projectId, 'meta_capi', 'live'),
    );
    await db.query(
      'insert into integration_tokens (project_id, integration_id, account_ref, enc_value, key_id) values ($1,$2,$3,$4,$5)',
      [b.projectId, bi.id, '555000111222', enc.rows[0].enc_value, enc.rows[0].key_id],
    );
    setGraphFetch(fakeMeta([answers.success]).fetch);
    await expect(send(b)).rejects.toThrow(); // fails to open: never a send with A's token
  });
});

describe('logs', () => {
  it('never carry the token, phone, email or name, on success or on failure', async () => {
    const lines: string[] = [];
    for (const m of ['log', 'error', 'warn', 'info'] as const) {
      vi.spyOn(console, m).mockImplementation((...a: unknown[]) => void lines.push(a.join(' ')));
    }
    const ok = await makeCase();
    setGraphFetch(fakeMeta([answers.success]).fetch);
    await send(ok);
    const bad = await makeCase();
    setGraphFetch(fakeMeta([answers.badToken]).fetch);
    await send(bad);
    const flaky = await makeCase();
    setGraphFetch(fakeMeta([answers.serverError]).fetch);
    await send(flaky).catch(() => undefined);
    expect(lines.length).toBeGreaterThan(0);
    const all = lines.join('\n');
    for (const secret of [TOKEN, PHONE, EMAIL, 'Fake Person', 'fake-app-secret']) {
      expect(all).not.toContain(secret);
    }
  });
});

describe('ordering', () => {
  it('MQL → SQL → MQL makes three events, in order, each sent once, even when processed out of order', async () => {
    const c = await makeCase({ mapping: null });
    await db.query('update leads set status = $2, status_seq = 0 where id = $1', [c.leadId, 'new']);
    await db.query('delete from conversion_events where id = $1', [c.eventId]);
    await db.query(
      "insert into conversion_mappings (project_id, status, meta_event) values ($1,'mql','Lead'), ($1,'sql','QualifiedLead')",
      [c.projectId],
    );
    const by = { kind: 'user' as const, id: randomUUID() };
    for (const to of ['mql', 'sql', 'mql'] as const) {
      await withSystem(c.projectId, (tx) => changeStatus(tx, c.leadId, to, undefined, by));
    }
    const { rows } = await db.query(
      'select id, status, status_seq from conversion_events where lead_id = $1 order by status_seq',
      [c.leadId],
    );
    expect(rows.map((r) => [r.status, r.status_seq])).toEqual([
      ['mql', 1],
      ['sql', 2],
      ['mql', 3],
    ]);

    const meta = fakeMeta([answers.success]);
    setGraphFetch(meta.fetch);
    for (const i of [2, 0, 1, 2]) {
      await sendConversion({ conversionEventId: rows[i].id, projectId: c.projectId }, deps());
    }
    expect(meta.calls).toHaveLength(3); // the repeat of #3 sent nothing
    const sent = meta.calls.map(
      (x) =>
        (x.body as { data: { event_id: string; event_name: string; event_time: number }[] })
          .data[0],
    );
    const bySeq = rows.map((r) => sent.find((e) => e?.event_id === r.id));
    expect(bySeq.map((e) => e?.event_name)).toEqual(['Lead', 'QualifiedLead', 'Lead']);
    const times = bySeq.map((e) => e?.event_time as number);
    expect(times[0]).toBeLessThanOrEqual(times[1] as number);
    expect(times[1]).toBeLessThanOrEqual(times[2] as number);
  });
});

describe('classify', () => {
  it('treats anything that is not a Graph answer as retryable', () => {
    expect(classify(new Error('boom'))).toEqual({ retry: true, code: 'unexpected' });
  });
});
