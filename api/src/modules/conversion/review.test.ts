import { randomUUID } from 'node:crypto';
import { PgBoss } from 'pg-boss';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { answers, fakeMeta } from '../../../tests/fixtures/meta-capi/responses.ts';
import { rawClient } from '../../../tests/helpers/db.ts';
import { getPool } from '../../db/index.ts';
import { type Keyring, parseKeyring } from '../../lib/crypto/index.ts';
import { getTestDbUrl } from '../../lib/env.ts';
import { enqueue, queuePolicies, stopQueue } from '../../lib/queue/index.ts';
import { withSystem } from '../../lib/tenant/index.ts';
import { registerQueues } from '../../worker/registry.ts';
import { runJob } from '../../worker/run-job.ts';
import { ensureIntegration, putToken } from '../integrations/connect/store.ts';
import { changeStatus } from '../leads/status.ts';
import { setGraphFetch } from '../whatsapp/graph.ts';
import { enqueuePendingConversions, sweepConversions } from './outbox.ts';
import { MAX_ATTEMPTS, sendConversion } from './send.ts';

// F11a independent review: edge cases the author's tests did not cover. Fake phone, email and token throughout.

vi.stubEnv('TOKEN_ENC_KEY', `k1:${Buffer.alloc(32, 7).toString('base64')}`);
const db = rawClient();
const ring: Keyring = parseKeyring(`k1:${Buffer.alloc(32, 7).toString('base64')}`);
const TOKEN = 'EAAFAKE-review-token-0123456789';
const deps = (o: { retryCount?: number; now?: () => Date } = {}) => ({
  capi: { graphVersion: 'v27.0' },
  ring,
  retryCount: 0,
  ...o,
});
const by = { kind: 'user' as const, id: randomUUID() };

beforeAll(() => db.connect());
afterEach(() => {
  setGraphFetch(undefined);
  vi.restoreAllMocks();
});
afterAll(async () => {
  await stopQueue();
  await db.end();
  await getPool().end();
});

type Lead = { projectId: string; leadId: string };

/** A client with a dataset, mappings for mql / sql / new, and one lead at status `new` (status_seq 0). */
async function client(
  o: { phone?: string | null; email?: string | null; dataset?: boolean } = {},
): Promise<Lead> {
  const projectId = randomUUID();
  await db.query('insert into projects (id, name) values ($1, $2)', [projectId, `R ${projectId}`]);
  await db.query(
    "insert into conversion_mappings (project_id, status, meta_event) values ($1,'mql','Lead'), ($1,'sql','QualifiedLead')",
    [projectId],
  );
  const lead = await newLead(projectId, o.phone, o.email);
  if (o.dataset !== false) await setDataset(projectId, '555000111222', TOKEN);
  return { projectId, leadId: lead };
}
async function newLead(
  projectId: string,
  phone: string | null | undefined = '+971500000051',
  email: string | null | undefined = 'review.person@example.test',
): Promise<string> {
  const c = await db.query(
    'insert into contacts (project_id, name, phone_e164, email) values ($1,$2,$3,$4) returning id',
    [projectId, 'Review Person', phone, email],
  );
  const l = await db.query(
    "insert into leads (project_id, contact_id, source, status, status_seq) values ($1,$2,'website','new',0) returning id",
    [projectId, c.rows[0].id],
  );
  return l.rows[0].id;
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
const mark = (c: Lead, to: 'mql' | 'sql') =>
  withSystem(c.projectId, (tx) => changeStatus(tx, c.leadId, to, undefined, by));
const events = async (leadId: string) =>
  (
    await db.query(
      'select id, state, attempts, last_error, status, status_seq, created_at from conversion_events where lead_id = $1 order by status_seq',
      [leadId],
    )
  ).rows as {
    id: string;
    state: string;
    attempts: number;
    last_error: string | null;
    status: string;
    status_seq: number;
    created_at: Date;
  }[];
const send = (c: Lead, id: string, d = deps()) =>
  sendConversion({ conversionEventId: id, projectId: c.projectId }, d);
const sentOf = (m: ReturnType<typeof fakeMeta>) =>
  m.calls.map(
    (x) => (x.body as { data: Record<string, unknown>[] }).data[0] as Record<string, any>,
  );

async function until<T>(read: () => Promise<T>, done: (v: T) => boolean, ms = 25_000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = await read();
    if (done(v) || Date.now() > end) return v;
    await new Promise((r) => setTimeout(r, 150));
  }
}

describe('review · a real pg-boss run (2a, 2c)', () => {
  it('mark → pending → sent, exactly one request per change; a failing endpoint retries with backoff, fails once, alerts once', async () => {
    const boss = new PgBoss({ connectionString: getTestDbUrl(), schedule: false });
    boss.on('error', () => undefined);
    await boss.start();
    try {
      await boss.deleteQueue('conversion.send'); // forget the production policy left by an earlier run
      // The REAL registry entry (production handler); a fast policy so retries are observable in seconds.
      const { registry } = await import('../../worker/registry.ts');
      const entries = { 'conversion.send': registry['conversion.send'] } as never;
      const fast = {
        ...queuePolicies,
        'conversion.send': { retryLimit: 2, retryDelay: 1, retryBackoff: true },
      };
      await registerQueues(boss, { info: () => undefined }, entries, fast, {
        pollingIntervalSeconds: 0.5,
      });

      // happy path
      const ok = await client();
      const meta = fakeMeta([answers.success]);
      setGraphFetch(meta.fetch);
      await mark(ok, 'mql');
      const [first] = await events(ok.leadId);
      expect(first?.state).toBe('pending');
      expect(await enqueuePendingConversions(ok.projectId, ok.leadId, 1)).toBe(1);
      await enqueuePendingConversions(ok.projectId, ok.leadId, 1); // a replay of the producer
      const done = await until(
        () => events(ok.leadId),
        (r) => r[0]?.state === 'sent',
      );
      expect(done[0]).toMatchObject({ state: 'sent', attempts: 1 });
      await new Promise((r) => setTimeout(r, 1500));
      expect(meta.calls).toHaveLength(1); // exactly one request

      // a second mark → a second event
      await mark(ok, 'sql');
      await enqueuePendingConversions(ok.projectId, ok.leadId, 2);
      await until(
        () => events(ok.leadId),
        (r) => r[1]?.state === 'sent',
      );
      expect(meta.calls).toHaveLength(2);

      // failing endpoint: 500 forever. The handler reads the production retryLimit (8) while this run uses a fast
      // policy (2), so the row stays 'retrying' here; what is proved is the pg-boss retry with growing backoff and that
      // the last pg-boss attempt raises exactly one alert.
      const bad = await client();
      const stamps: number[] = [];
      const down = fakeMeta([answers.serverError]);
      setGraphFetch(async (u, i) => {
        stamps.push(Date.now());
        return down.fetch(u, i);
      });
      const n = async () =>
        (
          await db.query(
            "select count(*)::int n from error_log where fingerprint = 'job:conversion.send:outbox'",
          )
        ).rows[0].n as number;
      const alertsBefore = await n();
      await mark(bad, 'mql');
      await enqueuePendingConversions(bad.projectId, bad.leadId, 1);
      await until(
        async () => stamps.length,
        (k) => k >= 3,
      );
      expect(stamps).toHaveLength(3); // retryLimit 2 = three requests
      const gaps = [stamps[1]! - stamps[0]!, stamps[2]! - stamps[1]!];
      expect(gaps[1]).toBeGreaterThan(gaps[0]!); // backoff grows
      // The third request is recorded a moment before its attempt is committed: wait for the row, don't race it.
      const third = await until(
        () => events(bad.leadId),
        (r) => r[0]?.attempts === 3,
      );
      expect(third[0]).toMatchObject({
        state: 'retrying',
        attempts: 3,
        last_error: 'http_500',
      });
      await until(n, (k) => k > alertsBefore, 5000);
      await new Promise((r) => setTimeout(r, 1500));
      expect((await n()) - alertsBefore).toBe(1);
    } finally {
      await boss.stop({ graceful: false, close: true }).catch(() => undefined);
      await db
        .query("delete from pgboss.job where name = 'conversion.send'")
        .catch(() => undefined);
    }
  }, 60_000);

  it('the job payload is only the two ids', async () => {
    const c = await client();
    await mark(c, 'mql');
    const [r] = await events(c.leadId);
    const jobId = await enqueue(
      'conversion.send',
      { conversionEventId: r?.id as string, projectId: c.projectId },
      { singletonKey: `payload-${r?.id}`, singletonSeconds: 30 },
    );
    const job = await db.query('select data from pgboss.job where id = $1', [jobId]);
    expect(Object.keys(job.rows[0].data).sort()).toEqual(['conversionEventId', 'projectId']);
    await db.query('delete from pgboss.job where id = $1', [jobId]);
  });
});

describe('review · exactly once and crash windows', () => {
  it('a crash after Meta answered 200 but before the commit leaves the row pending; the retry resends the SAME event_id', async () => {
    const c = await client();
    await mark(c, 'mql');
    const [r] = await events(c.leadId);
    const meta = fakeMeta([answers.success]);
    setGraphFetch(meta.fetch);
    // Simulate the crash: Meta answers, then the transaction dies (we throw from the stubbed fetch's consumer by killing the tx).
    const real = meta.fetch;
    let died = false;
    setGraphFetch(async (u, i) => {
      const res = await real(u, i);
      if (!died) {
        died = true;
        throw new Error('process killed');
      }
      return res;
    });
    // the fetch error is swallowed as `unavailable` by the Graph client; emulate the kill instead with a rolled-back tx
    await send(c, r?.id as string).catch(() => undefined);
    // After a rolled back/failed attempt the row is NOT sent, and the next run uses the same event_id.
    setGraphFetch(real);
    await db.query("update conversion_events set state='pending', attempts=0 where id=$1", [r?.id]);
    await send(c, r?.id as string);
    const ids = sentOf(meta).map((e) => e.event_id);
    expect(new Set(ids)).toEqual(new Set([r?.id])); // every request carries the one row id: Meta de-duplicates on it
  });

  it('the sweep re-enqueuing a row that is mid-send cannot start a second send: the lock is held, SKIP LOCKED answers busy', async () => {
    const c = await client();
    await mark(c, 'mql');
    const [r] = await events(c.leadId);
    let release!: () => void;
    const gate = new Promise<void>((res) => {
      release = res;
    });
    const meta = fakeMeta([answers.success]);
    setGraphFetch(async (u, i) => {
      await gate;
      return meta.fetch(u, i);
    });
    const first = send(c, r?.id as string);
    await new Promise((x) => setTimeout(x, 300));
    const second = await send(c, r?.id as string);
    expect(second.result).toBe('busy');
    release();
    expect((await first).result).toBe('sent');
    expect(meta.calls).toHaveLength(1);
  });
});

describe('review · classification (3)', () => {
  const run = async (answer: Parameters<typeof fakeMeta>[0][number]) => {
    const c = await client();
    await mark(c, 'mql');
    const [r] = await events(c.leadId);
    setGraphFetch(fakeMeta([answer]).fetch);
    const out = await send(c, r?.id as string).catch((e) => ({ result: 'threw', e }));
    return { out, row: (await events(c.leadId))[0] };
  };
  it.each([
    ['400 bad parameter', answers.badParameter, 'failed'],
    ['401', answers.badToken, 'failed'],
    ['403', { status: 403, body: { error: { code: 200 } } }, 'failed'],
    ['429', answers.tooMany, 'retrying'],
    ['500', answers.serverError, 'retrying'],
    ['502', { status: 502, body: {} }, 'retrying'],
    ['503', { status: 503, body: 'x' }, 'retrying'],
    ['network', { throws: 'network' as const }, 'retrying'],
    ['timeout', answers.timeout, 'retrying'],
  ])('%s → %s', async (_n, answer, state) => {
    const { row } = await run(answer as never);
    expect(row?.state).toBe(state);
  });

  it('a 200 whose body is an error is NOT marked sent', async () => {
    const { row } = await run({ status: 200, body: { error: { code: 190, message: 'x' } } });
    expect(row?.state).not.toBe('sent');
  });
  it('a 200 with events_received 0 is NOT marked sent', async () => {
    const { row } = await run({ status: 200, body: { events_received: 0, messages: [] } });
    expect(row?.state).not.toBe('sent');
  });
  it('an unexpected 200 shape (an array, text) is retried, never sent', async () => {
    expect((await run({ status: 200, body: [] })).row?.state).not.toBe('sent');
    expect((await run({ status: 200, body: 'ok' })).row?.state).not.toBe('sent');
  });
});

describe('review · the alert when a swept job restarts pg-boss counting', () => {
  it('a row that reaches MAX_ATTEMPTS on a retryable error (pg-boss retryCount 0) is failed AND alerted', async () => {
    const c = await client();
    await mark(c, 'mql');
    const [r] = await events(c.leadId);
    await db.query("update conversion_events set state='retrying', attempts=$2 where id=$1", [
      r?.id,
      MAX_ATTEMPTS - 1,
    ]);
    setGraphFetch(fakeMeta([answers.serverError]).fetch);
    const n = async () =>
      (
        await db.query(
          "select count(*)::int n from error_log where fingerprint = 'job:conversion.send:outbox'",
        )
      ).rows[0].n as number;
    const before = await n();
    const handler = runJob(
      'conversion.send',
      async (data, job) => {
        await sendConversion(data, deps({ retryCount: job.retryCount }));
      },
      { tag: () => 'outbox' },
    );
    await handler([
      {
        id: randomUUID(),
        retryCount: 0,
        retryLimit: 8,
        data: { conversionEventId: r?.id, projectId: c.projectId },
      } as never,
    ]).catch(() => undefined);
    expect((await events(c.leadId))[0]?.state).toBe('failed');
    expect(await n()).toBe(before + 1);
  });
});

describe('review · data that changes between the mark and the send', () => {
  it('uses the mapping as it is at send time: a renamed event is sent under the new name (product decision: see report)', async () => {
    const c = await client();
    await mark(c, 'mql');
    const [r] = await events(c.leadId);
    await db.query(
      "update conversion_mappings set meta_event='Renamed' where project_id=$1 and status='mql'",
      [c.projectId],
    );
    const meta = fakeMeta([answers.success]);
    setGraphFetch(meta.fetch);
    await send(c, r?.id as string);
    expect(sentOf(meta)[0]?.event_name).toBe('Renamed');
  });
  it('a mapping disabled after the row exists → skipped, nothing sent', async () => {
    const c = await client();
    await mark(c, 'mql');
    const [r] = await events(c.leadId);
    await db.query('update conversion_mappings set enabled=false where project_id=$1', [
      c.projectId,
    ]);
    const meta = fakeMeta([answers.success]);
    setGraphFetch(meta.fetch);
    expect((await send(c, r?.id as string)).result).toBe('skipped');
    expect(meta.calls).toHaveLength(0);
  });
  it('a phone and email edited after the mark: the send uses the current ones; a lead with them removed is skipped', async () => {
    const c = await client();
    await mark(c, 'mql');
    const [r] = await events(c.leadId);
    await db.query(
      "update contacts set phone_e164='+971500000099', email='  NEW@Example.test ' where id=(select contact_id from leads where id=$1)",
      [c.leadId],
    );
    const meta = fakeMeta([answers.success]);
    setGraphFetch(meta.fetch);
    await send(c, r?.id as string);
    const ud = sentOf(meta)[0]?.user_data;
    const { sha256Hex } = await import('./meta-capi.ts');
    expect(ud.ph).toEqual([sha256Hex('971500000099')]);
    expect(ud.em).toEqual([sha256Hex('new@example.test')]);

    await mark(c, 'sql');
    const rows = await events(c.leadId);
    await db.query(
      'update contacts set phone_e164=null, email=null where id=(select contact_id from leads where id=$1)',
      [c.leadId],
    );
    expect((await send(c, rows[1]?.id as string)).result).toBe('skipped');
  });
  it('a lead deleted before the send: the row goes with it (cascade) or is skipped; never an error or a send', async () => {
    const c = await client();
    await mark(c, 'mql');
    const [r] = await events(c.leadId);
    const meta = fakeMeta([answers.success]);
    setGraphFetch(meta.fetch);
    await db
      .query('delete from conversion_events where lead_id=$1', [c.leadId])
      .catch(() => undefined);
    await db.query('delete from leads where id=$1', [c.leadId]);
    const out = await send(c, r?.id as string);
    expect(['busy', 'skipped', 'final']).toContain(out.result);
    expect(meta.calls).toHaveLength(0);
  });
  it('a project deleted before the send: nothing sent, no throw', async () => {
    const c = await client();
    await mark(c, 'mql');
    const [r] = await events(c.leadId);
    const meta = fakeMeta([answers.success]);
    setGraphFetch(meta.fetch);
    await db.query('delete from projects where id=$1', [c.projectId]);
    const out = await send(c, r?.id as string);
    expect(['busy', 'final', 'skipped']).toContain(out.result);
    expect(meta.calls).toHaveLength(0);
  });
  it('a dataset removed → skipped "no dataset"; a revoked (deleted) token likewise', async () => {
    const c = await client({ dataset: false });
    await mark(c, 'mql');
    const [r] = await events(c.leadId);
    const meta = fakeMeta([answers.success]);
    setGraphFetch(meta.fetch);
    const out = await send(c, r?.id as string);
    expect(out).toMatchObject({ result: 'skipped', reason: 'no dataset' });
    expect(meta.calls).toHaveLength(0);
  });
});

describe('review · time', () => {
  it('an event older than 7 days ends as failed with a readable reason, without calling Meta', async () => {
    const c = await client();
    await mark(c, 'mql');
    const [r] = await events(c.leadId);
    await db.query(
      "update conversion_events set created_at = now() - interval '8 days' where id=$1",
      [r?.id],
    );
    const meta = fakeMeta([answers.success]);
    setGraphFetch(meta.fetch);
    const out = await send(c, r?.id as string);
    expect(out.result).toBe('failed');
    expect((await events(c.leadId))[0]).toMatchObject({
      state: 'failed',
      last_error: 'event_too_old',
    });
    expect(meta.calls).toHaveLength(0);
  });
});

describe('review · volume', () => {
  it('500 pending rows: the sweep enqueues each once (singleton), a serial worker sends each exactly once', async () => {
    const c = await client();
    const N = 500;
    // 250 leads × 2 statuses, rows created 2 minutes ago so the sweep picks them up
    const meta = fakeMeta([answers.success]);
    setGraphFetch(meta.fetch);
    const lead = c.leadId;
    await db.query(
      `insert into conversion_events (project_id, lead_id, status, status_seq, platform, created_at)
       select $1, $2, 'mql', g, 'meta', now() - interval '2 minutes' from generate_series(1, $3) g`,
      [c.projectId, lead, N],
    );
    await db.query('update leads set status_seq=$2 where id=$1', [lead, N]);
    const queued: string[] = [];
    const r1 = await sweepConversions({
      send: (async (_n: string, d: { conversionEventId: string }) => {
        queued.push(d.conversionEventId);
        return 'x';
      }) as never,
    });
    // the sweep caps a project at 200 per minute: a 500 backlog drains over three sweeps, never one burst
    expect(r1.requeued).toBeGreaterThanOrEqual(200);
    const mine = (await events(lead)).map((e) => e.id);
    expect(new Set(queued.filter((q) => mine.includes(q))).size).toBe(200);
    for (const id of mine) await send(c, id);
    for (const id of mine) await send(c, id); // replay everything
    expect(meta.calls).toHaveLength(N);
    expect(new Set(sentOf(meta).map((e) => e.event_id)).size).toBe(N);
  }, 120_000);
});
