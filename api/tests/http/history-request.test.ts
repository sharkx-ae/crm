import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { getPool } from '../../src/db/index.ts';
import { parseKeyring, sealToken } from '../../src/lib/crypto/index.ts';
import type { MetaEnv } from '../../src/lib/env.ts';
import { withSystem } from '../../src/lib/tenant/index.ts';
import { integrations, integrationTokens } from '../../src/modules/integrations/hub/schema.ts';
import { projects } from '../../src/modules/projects/schema.ts';
import { setGraphFetch } from '../../src/modules/whatsapp/graph.ts';
import { waNumbers } from '../../src/modules/whatsapp/schema.ts';
import { requestHistorySync, watchSyncs } from '../../src/modules/whatsapp/sync.ts';
import { rawClient } from '../helpers/db.ts';
import { graphFixture, TEST_APP_ID, TEST_APP_SECRET, TEST_ENC_KEY } from '../helpers/whatsapp.ts';

// F3b T9 (plan §9.3 "History sync (fake clock)"). The Graph is a stub that answers with hand-built shapes; nothing here
// talks to Meta. Timestamps are moved in the database, so the watchdog never acts on other test files' numbers.
const raw = rawClient();
const ring = parseKeyring(TEST_ENC_KEY);
const meta: MetaEnv = {
  appId: TEST_APP_ID,
  appSecret: TEST_APP_SECRET,
  graphVersion: 'v27.0',
  limited: false,
};
const deps = { meta, ring };
const TOKEN = 'EAAFIXTUREsyncTOKEN0123456789';
const H = 3_600_000;

beforeAll(() => raw.connect());
afterEach(() => {
  setGraphFetch(undefined);
  vi.restoreAllMocks();
});
afterAll(async () => {
  await raw.end();
  await getPool().end();
});

const digits = (n: number) => String(Math.floor(10 ** (n - 1) + Math.random() * 9 * 10 ** (n - 1)));

type Num = { projectId: string; numberId: string; phoneNumberId: string; wabaId: string };

async function newNumber(
  o: { token?: boolean; onboardedAgoMs?: number; state?: string; pct?: number } = {},
): Promise<Num> {
  const projectId = randomUUID();
  const phoneNumberId = `3${digits(14)}`;
  const wabaId = `2${digits(14)}`;
  const numberId = await withSystem(projectId, async (tx) => {
    await tx.insert(projects).values({ id: projectId, name: `Sync ${projectId}` });
    const [integration] = await tx
      .insert(integrations)
      .values({ projectId, platform: 'whatsapp', status: 'connected', mode: 'live' })
      .returning({ id: integrations.id });
    if (o.token !== false && integration) {
      const sealed = sealToken(
        ring,
        TOKEN,
        `integration_tokens:${projectId}:${integration.id}:${wabaId}`,
      );
      await tx.insert(integrationTokens).values({
        projectId,
        integrationId: integration.id,
        accountRef: wabaId,
        encValue: sealed.encValue,
        keyId: sealed.keyId,
      });
    }
    const [n] = await tx
      .insert(waNumbers)
      .values({
        projectId,
        phoneE164: `+9714${digits(8)}`,
        phoneNumberId,
        wabaId,
        onboardedAt: new Date(Date.now() - (o.onboardedAgoMs ?? 0)),
        syncState: (o.state as 'none') ?? 'none',
        syncPct: o.pct ?? 0,
      })
      .returning({ id: waNumbers.id });
    return n?.id ?? '';
  });
  return { projectId, numberId, phoneNumberId, wabaId };
}

type Call = { url: string; method: string; auth: string | null; body: unknown };
/** A Graph stub: `answers` in order, each a fixture and status. The last one repeats. */
function stubGraph(answers: { fixture: string; status: number }[]): Call[] {
  const calls: Call[] = [];
  setGraphFetch(async (url, init) => {
    const headers = (init.headers ?? {}) as Record<string, string>;
    calls.push({
      url,
      method: init.method ?? 'GET',
      auth: headers.authorization ?? null,
      body: typeof init.body === 'string' ? JSON.parse(init.body) : null,
    });
    const a = answers[Math.min(calls.length - 1, answers.length - 1)] as {
      fixture: string;
      status: number;
    };
    return new Response(JSON.stringify(graphFixture(a.fixture)), {
      status: a.status,
      headers: { 'content-type': 'application/json' },
    });
  });
  return calls;
}
const OK = { fixture: 'smb-app-data-ok', status: 200 };
const REFUSED = { fixture: 'smb-app-data-error-4xx', status: 400 };
const DOWN = { fixture: 'smb-app-data-error-4xx', status: 503 };

type Row = {
  sync_state: string;
  sync_contacts_at: Date | null;
  sync_history_at: Date | null;
  sync_attempt_at: Date | null;
  sync_last_chunk_at: Date | null;
  sync_pct: number;
};
const rowOf = async (n: Num): Promise<Row> =>
  (await raw.query<Row>('select * from wa_numbers where id = $1', [n.numberId])).rows[0] as Row;
const audits = async (n: Num) =>
  (
    await raw.query<{ meta: { from: string; to: string } }>(
      `select meta from audit_log where project_id = $1 and action = 'wa_number.sync_changed' order by at, id`,
      [n.projectId],
    )
  ).rows.map((r) => `${r.meta.from}>${r.meta.to}`);

describe('requestHistorySync', () => {
  it('asks for the contacts, then the history, once each, with the right call shape', async () => {
    const n = await newNumber();
    const calls = stubGraph([OK]);
    expect(await requestHistorySync(n.numberId, new Date(), deps)).toBe('requested');

    expect(
      calls.map((c) => [c.method, new URL(c.url).pathname.split('/').slice(2).join('/')]),
    ).toEqual([
      ['POST', `${n.phoneNumberId}/smb_app_data`],
      ['POST', `${n.phoneNumberId}/smb_app_data`],
    ]);
    expect(calls.map((c) => c.body)).toEqual([
      { messaging_product: 'whatsapp', sync_type: 'smb_app_state_sync' },
      { messaging_product: 'whatsapp', sync_type: 'history' },
    ]);
    for (const c of calls) {
      expect(c.auth).toBe(`Bearer ${TOKEN}`); // opened with the right row-bound AAD
      expect(new URL(c.url).searchParams.get('appsecret_proof')).toMatch(/^[0-9a-f]{64}$/);
    }
    const row = await rowOf(n);
    expect(row.sync_state).toBe('syncing');
    expect(row.sync_contacts_at).not.toBeNull();
    expect(row.sync_history_at).not.toBeNull();
    expect(await audits(n)).toEqual(['none>syncing']);

    // a second run does nothing: no Graph call, same state
    expect(await requestHistorySync(n.numberId, new Date(), deps)).toBe('skipped');
    expect(calls).toHaveLength(2);
  });

  it('never lets the token reach a log line, an audit row, an error row or a webhook row', async () => {
    const n = await newNumber();
    const lines: string[] = [];
    vi.spyOn(console, 'log').mockImplementation((...a: unknown[]) => void lines.push(a.join(' ')));
    vi.spyOn(console, 'error').mockImplementation(
      (...a: unknown[]) => void lines.push(a.join(' ')),
    );
    stubGraph([OK]);
    await requestHistorySync(n.numberId, new Date(), deps);
    stubGraph([REFUSED]);
    const failing = await newNumber();
    expect(await requestHistorySync(failing.numberId, new Date(), deps)).toBe('refused');

    expect(lines.length).toBeGreaterThan(0); // something was logged: request id, codes
    const everything = lines.join('\n');
    expect(everything).not.toContain(TOKEN);
    expect(everything).not.toContain('appsecret_proof');
    for (const table of ['audit_log', 'error_log']) {
      const dump = (
        await raw.query(`select t::text as x from ${table} t order by 1 desc limit 500`)
      ).rows
        .map((r: { x: string }) => r.x)
        .join('\n');
      expect(dump, table).not.toContain(TOKEN);
    }
  });

  it('a 4xx on a first attempt is refused (not thrown, so the job is not retried) and goes back to "not requested", so the next pass is a first attempt again', async () => {
    const n = await newNumber();
    const calls = stubGraph([REFUSED]);
    expect(await requestHistorySync(n.numberId, new Date(), deps)).toBe('refused');
    const row = await rowOf(n);
    expect(row).toMatchObject({
      sync_state: 'none',
      sync_contacts_at: null,
      sync_history_at: null,
      sync_attempt_at: null,
    });
    // the next pass meets the same refusal and is refused the same way: it is not mistaken for a repeat of an accepted request
    // (each run asks for the contacts, then, because the two requests are independent, for the history)
    expect(await requestHistorySync(n.numberId, new Date(), deps)).toBe('refused');
    expect(calls).toHaveLength(4);
    expect((await rowOf(n)).sync_history_at).toBeNull();
  });

  it('e-mails a refusal only in the first 20 minutes after connecting, once per pass, with the codes', async () => {
    const reports = async () =>
      Number(
        (
          await raw.query<{ n: string }>(
            `select count(*) as n from error_log where fingerprint = 'wa.sync:history_refused'`,
          )
        ).rows[0]?.n ?? 0,
      );
    const young = await newNumber();
    stubGraph([REFUSED]);
    const before = await reports();
    expect(await requestHistorySync(young.numberId, new Date(), deps)).toBe('refused');
    expect(await reports()).toBeGreaterThan(before);

    // an hour later the same refusal is only logged
    const old = await newNumber();
    await raw.query(
      `update wa_numbers set onboarded_at = now() - interval '3 hours' where id = $1`,
      [old.numberId],
    );
    stubGraph([REFUSED]);
    const mid = await reports();
    expect(await requestHistorySync(old.numberId, new Date(), deps)).toBe('refused');
    expect(await reports()).toBe(mid);
  });

  it('a refused contacts request does not stop the history request, and is reported once by code', async () => {
    const n = await newNumber();
    const calls = stubGraph([REFUSED, OK]);
    expect(await requestHistorySync(n.numberId, new Date(), deps)).toBe('requested');
    expect(calls.map((c) => (c.body as { sync_type: string }).sync_type)).toEqual([
      'smb_app_state_sync',
      'history',
    ]);
    const row = await rowOf(n);
    expect(row.sync_contacts_at).toBeNull();
    expect(row.sync_history_at).not.toBeNull();
    expect(row.sync_state).toBe('syncing');
  });

  it('a refused history request on a reconnect of a number that already has chats is done, not a failure', async () => {
    const n = await newNumber();
    const contactId = randomUUID();
    await raw.query(`insert into contacts (id, project_id, phone_e164) values ($1, $2, $3)`, [
      contactId,
      n.projectId,
      `+9715${digits(8)}`,
    ]);
    await raw.query(
      `insert into wa_conversations (project_id, number_id, contact_id, last_message_at) values ($1, $2, $3, now())`,
      [n.projectId, n.numberId, contactId],
    );
    const calls = stubGraph([REFUSED]);
    expect(await requestHistorySync(n.numberId, new Date(), deps)).toBe('requested');
    expect(calls).toHaveLength(2); // contacts, then history: both refused, neither throws
    const row = await rowOf(n);
    expect(row.sync_state).toBe('done');
    expect(row.sync_history_at).toBeNull();
    expect(await audits(n)).toEqual(['none>done']);
    // nothing is left for the watchdog or the retry to start again
    const again = stubGraph([REFUSED]);
    expect(await requestHistorySync(n.numberId, new Date(), deps)).toBe('skipped');
    expect(again).toHaveLength(0);
  });

  it('a refused history request on a reconnect still fails when a token or permission is the reason', async () => {
    const n = await newNumber();
    const contactId = randomUUID();
    await raw.query(`insert into contacts (id, project_id, phone_e164) values ($1, $2, $3)`, [
      contactId,
      n.projectId,
      `+9715${digits(8)}`,
    ]);
    await raw.query(
      `insert into wa_conversations (project_id, number_id, contact_id, last_message_at) values ($1, $2, $3, now())`,
      [n.projectId, n.numberId, contactId],
    );
    stubGraph([{ fixture: 'error-token-190', status: 400 }]);
    await expect(requestHistorySync(n.numberId, new Date(), deps)).rejects.toMatchObject({
      code: 190,
    });
    expect((await rowOf(n)).sync_state).toBe('none');
  });

  it('code 10 refuses the import only: history is still asked for, the number stays connected, and chats do not make it done', async () => {
    const n = await newNumber();
    const contactId = randomUUID();
    await raw.query(`insert into contacts (id, project_id, phone_e164) values ($1, $2, $3)`, [
      contactId,
      n.projectId,
      `+9715${digits(8)}`,
    ]);
    await raw.query(
      `insert into wa_conversations (project_id, number_id, contact_id, last_message_at) values ($1, $2, $3, now())`,
      [n.projectId, n.numberId, contactId],
    );
    const calls = stubGraph([{ fixture: 'smb-app-data-error-10', status: 400 }]);
    expect(await requestHistorySync(n.numberId, new Date(), deps)).toBe('refused');
    expect(calls.map((c) => (c.body as { sync_type: string }).sync_type)).toEqual([
      'smb_app_state_sync',
      'history',
    ]);
    expect(await rowOf(n)).toMatchObject({
      sync_state: 'none',
      sync_attempt_at: null,
      sync_history_at: null,
      health: 'connected',
      health_reason: null,
    });
    // contacts refused, history accepted: the import runs
    stubGraph([{ fixture: 'smb-app-data-error-10', status: 400 }, OK]);
    expect(await requestHistorySync(n.numberId, new Date(), deps)).toBe('requested');
    expect((await rowOf(n)).sync_state).toBe('syncing');
  });

  it('a dead token on the contacts request still ends the run before the history request', async () => {
    const n = await newNumber();
    const calls = stubGraph([{ fixture: 'error-token-190', status: 400 }, OK]);
    await expect(requestHistorySync(n.numberId, new Date(), deps)).rejects.toMatchObject({
      kind: 'rejected',
      code: 190,
    });
    expect(calls).toHaveLength(1);
    expect((await rowOf(n)).sync_history_at).toBeNull();
  });

  it('a request that may have reached Meta (timeout or 5xx) is repeated, and a 4xx on that repeat counts as accepted', async () => {
    const n = await newNumber();
    stubGraph([DOWN]);
    await expect(requestHistorySync(n.numberId, new Date(), deps)).rejects.toMatchObject({
      kind: 'unavailable',
    });
    const mid = await rowOf(n);
    expect(mid.sync_attempt_at).not.toBeNull(); // outcome unknown: the marker stays
    expect(mid.sync_contacts_at).toBeNull();

    // Meta now refuses the repeat of the contacts request (it already had the first one): counted as accepted. The history
    // step was never attempted, so it is a first attempt and Meta accepts it. The attempt is aged past the in-flight
    // window: a retry this soon is another worker still inside the call, and production retries after 60s.
    await raw.query(
      `update wa_numbers set sync_attempt_at = now() - interval '60 seconds' where id = $1`,
      [n.numberId],
    );
    const calls = stubGraph([REFUSED, OK]);
    expect(await requestHistorySync(n.numberId, new Date(), deps)).toBe('requested');
    expect(calls).toHaveLength(2);
    const row = await rowOf(n);
    expect(row.sync_contacts_at).not.toBeNull();
    expect(row.sync_history_at).not.toBeNull();
    expect(row.sync_state).toBe('syncing');
  });

  it('a token rejection on a repeat is not treated as accepted', async () => {
    const n = await newNumber();
    stubGraph([DOWN]);
    await expect(requestHistorySync(n.numberId, new Date(), deps)).rejects.toMatchObject({
      kind: 'unavailable',
    });
    await raw.query(
      `update wa_numbers set sync_attempt_at = now() - interval '60 seconds' where id = $1`,
      [n.numberId],
    );
    stubGraph([{ fixture: 'error-token-190', status: 400 }]);
    await expect(requestHistorySync(n.numberId, new Date(), deps)).rejects.toMatchObject({
      kind: 'rejected',
      code: 190,
    });
    const row = await rowOf(n);
    expect(row.sync_contacts_at).toBeNull();
    expect(row.sync_history_at).toBeNull();
    expect(row.sync_state).toBe('none');
    const health = await raw.query<{ health: string; health_reason: string | null }>(
      'select health, health_reason from wa_numbers where id = $1',
      [n.numberId],
    );
    expect(health.rows[0]).toEqual({ health: 'broken', health_reason: 'token_rejected' });
  });

  it('HTTP 429 on a repeat is not treated as accepted and does not change health', async () => {
    const n = await newNumber();
    stubGraph([DOWN]);
    await expect(requestHistorySync(n.numberId, new Date(), deps)).rejects.toMatchObject({
      kind: 'unavailable',
    });
    await raw.query(
      `update wa_numbers set sync_attempt_at = now() - interval '60 seconds' where id = $1`,
      [n.numberId],
    );
    stubGraph([{ fixture: 'smb-app-data-error-4xx', status: 429 }]);
    await expect(requestHistorySync(n.numberId, new Date(), deps)).rejects.toMatchObject({
      kind: 'rejected',
      status: 429,
    });
    const row = await rowOf(n);
    expect(row.sync_contacts_at).toBeNull();
    expect(row.sync_history_at).toBeNull();
    expect(row.sync_state).toBe('none');
    const health = await raw.query<{ health: string; health_reason: string | null }>(
      'select health, health_reason from wa_numbers where id = $1',
      [n.numberId],
    );
    expect(health.rows[0]).toMatchObject({ health: 'connected', health_reason: null });
  });

  it('a second request started while the first is talking to Meta does not send another', async () => {
    const n = await newNumber();
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const calls: string[] = [];
    setGraphFetch(async (_url, init) => {
      const body =
        typeof init.body === 'string' ? (JSON.parse(init.body) as { sync_type: string }) : null;
      calls.push(body?.sync_type ?? '');
      if (calls.length === 1) await gate;
      return new Response(JSON.stringify(graphFixture('smb-app-data-ok')), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });
    const first = requestHistorySync(n.numberId, new Date(), deps);
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    expect(await requestHistorySync(n.numberId, new Date(), deps)).toBe('skipped');
    expect(calls).toHaveLength(1);
    release();
    expect(await first).toBe('requested');
    expect(calls).toEqual(['smb_app_state_sync', 'history']);
  });

  it('resumes after a crash between the request and the marker (attempt set, nothing accepted)', async () => {
    const n = await newNumber();
    const earlier = new Date(Date.now() - 60_000);
    await raw.query(
      `update wa_numbers set sync_contacts_at = $2, sync_attempt_at = $3 where id = $1`,
      [n.numberId, earlier, new Date(earlier.getTime() + 1000)],
    );
    const calls = stubGraph([REFUSED]); // the history request was made before the crash: Meta refuses the repeat
    expect(await requestHistorySync(n.numberId, new Date(), deps)).toBe('requested');
    expect(calls.map((c) => (c.body as { sync_type: string }).sync_type)).toEqual(['history']); // contacts not asked twice
    expect((await rowOf(n)).sync_state).toBe('syncing');
  });

  it('the 24 hour window is for the request: one second inside requests, at 24 h it is missed with no Graph call', async () => {
    const now = new Date();
    const inside = await newNumber({ onboardedAgoMs: 24 * H - 1000 });
    const calls = stubGraph([OK]);
    expect(await requestHistorySync(inside.numberId, now, deps)).toBe('requested');
    expect(calls).toHaveLength(2);

    const outside = await newNumber({ onboardedAgoMs: 24 * H });
    const more = stubGraph([OK]);
    expect(await requestHistorySync(outside.numberId, new Date(), deps)).toBe('missed');
    expect(more).toHaveLength(0);
    expect((await rowOf(outside)).sync_state).toBe('missed');
    expect(await audits(outside)).toEqual(['none>missed']);
  });

  it('does nothing without Meta settings (and says so once), without a stored token, or for a missing number', async () => {
    const n = await newNumber();
    const calls = stubGraph([OK]);
    const before = Number(
      (
        await raw.query<{ n: string }>(
          `select count(*) as n from error_log where fingerprint = 'wa.sync:not_configured'`,
        )
      ).rows[0]?.n,
    );
    expect(await requestHistorySync(n.numberId, new Date(), { meta: null, ring })).toBe(
      'not_configured',
    );
    expect(await requestHistorySync(n.numberId, new Date(), { meta, ring: null })).toBe(
      'not_configured',
    );
    expect(
      Number(
        (
          await raw.query<{ n: string }>(
            `select count(*) as n from error_log where fingerprint = 'wa.sync:not_configured'`,
          )
        ).rows[0]?.n,
      ),
    ).toBeGreaterThan(before);

    const seed = await newNumber({ token: false });
    expect(await requestHistorySync(seed.numberId, new Date(), deps)).toBe('no_token');
    expect(await requestHistorySync(randomUUID(), new Date(), deps)).toBe('missing');
    expect(calls).toHaveLength(0);
    expect((await rowOf(seed)).sync_state).toBe('none');
  });

  it('skips a number that is already done, declined or missed', async () => {
    const calls = stubGraph([OK]);
    for (const state of ['done', 'declined', 'missed']) {
      const n = await newNumber({ state });
      expect(await requestHistorySync(n.numberId, new Date(), deps), state).toBe('skipped');
    }
    expect(calls).toHaveLength(0);
  });
});

describe('watchSyncs', () => {
  const stubEnqueue = () => {
    const sent: { id: string; key: string | undefined }[] = [];
    const fn = vi.fn(async (_n: string, d: { numberId: string }, o?: { singletonKey?: string }) => {
      sent.push({ id: d.numberId, key: o?.singletonKey });
      return 'job';
    });
    return { sent, fn: fn as never };
  };
  const bucket = (now: Date) => Math.floor(now.getTime() / 600_000);

  it('asks less and less often: every 10 minutes in the first hour, hourly to 6 hours, then every 6 hours', async () => {
    const n = await newNumber();
    const now = new Date();
    const gapOf = async (ageMinutes: number) => {
      await raw.query(
        `update wa_numbers set onboarded_at = $2::timestamptz - make_interval(mins => $3) where id = $1`,
        [n.numberId, now.toISOString(), ageMinutes],
      );
      const sent: { opts: { singletonKey?: string; singletonSeconds?: number } | undefined }[] = [];
      const fn = async (_name: string, data: { numberId: string }, opts?: object) => {
        if (data.numberId === n.numberId) sent.push({ opts: opts as never });
        return 'job';
      };
      await watchSyncs(now, fn as never);
      return sent[0]?.opts?.singletonSeconds;
    };
    expect(await gapOf(5)).toBe(600);
    expect(await gapOf(90)).toBe(3600);
    expect(await gapOf(8 * 60)).toBe(21600);
  });

  it('queues a sync that never started, once per 10-minute bucket, and leaves a recent attempt alone', async () => {
    const fresh = await newNumber();
    const attempted = await newNumber();
    await raw.query(
      `update wa_numbers set sync_attempt_at = now() - interval '5 minutes' where id = $1`,
      [attempted.numberId],
    );
    const now = new Date();
    const q = stubEnqueue();
    await watchSyncs(now, q.fn);
    expect(q.sent.filter((s) => s.id === fresh.numberId)).toEqual([
      { id: fresh.numberId, key: `${fresh.numberId}:${bucket(now)}` },
    ]);
    expect(q.sent.filter((s) => s.id === attempted.numberId)).toEqual([]);
  });

  it('marks missed a sync that never started within 24 h, with an audit row and a health change', async () => {
    const n = await newNumber({ onboardedAgoMs: 25 * H });
    const q = stubEnqueue();
    const out = await watchSyncs(new Date(), q.fn);
    expect(out.missed).toBeGreaterThanOrEqual(1);
    expect((await rowOf(n)).sync_state).toBe('missed');
    expect(await audits(n)).toEqual(['none>missed']);
    expect(q.sent.filter((s) => s.id === n.numberId)).toEqual([]);
    expect(
      Number(
        (
          await raw.query<{ n: string }>(
            `select count(*) as n from change_feed where project_id = $1 and kind = 'health'`,
            [n.projectId],
          )
        ).rows[0]?.n,
      ),
    ).toBe(1);
  });

  it('ignores numbers with no stored token (seed data), however old', async () => {
    const seed = await newNumber({ token: false, onboardedAgoMs: 90 * 24 * H });
    const q = stubEnqueue();
    await watchSyncs(new Date(), q.fn);
    expect((await rowOf(seed)).sync_state).toBe('none');
    expect(q.sent.filter((s) => s.id === seed.numberId)).toEqual([]);
  });

  it('marks missed a sync whose request was accepted but sent no chunk for 12 hours, not before', async () => {
    const stalled = await newNumber({ state: 'syncing', pct: 0 });
    const waiting = await newNumber({ state: 'syncing', pct: 0 });
    await raw.query(
      `update wa_numbers set sync_history_at = now() - interval '12 hours 1 minute' where id = $1`,
      [stalled.numberId],
    );
    await raw.query(
      `update wa_numbers set sync_history_at = now() - interval '11 hours' where id = $1`,
      [waiting.numberId],
    );
    await watchSyncs(new Date(), stubEnqueue().fn);
    expect((await rowOf(stalled)).sync_state).toBe('missed');
    expect((await rowOf(waiting)).sync_state).toBe('syncing');
  });

  it('finishes a partial sync (progress below 100, an empty last phase) after an hour of quiet instead of marking it missed', async () => {
    const quiet = await newNumber({ state: 'syncing', pct: 40 });
    const recent = await newNumber({ state: 'syncing', pct: 40 });
    const oldQuiet = await newNumber({ state: 'syncing', pct: 40 });
    await raw.query(
      `update wa_numbers set sync_last_chunk_at = now() - interval '61 minutes' where id = $1`,
      [quiet.numberId],
    );
    await raw.query(
      `update wa_numbers set sync_last_chunk_at = now() - interval '30 minutes' where id = $1`,
      [recent.numberId],
    );
    await raw.query(
      `update wa_numbers set sync_last_chunk_at = now() - interval '13 hours' where id = $1`,
      [oldQuiet.numberId],
    );
    await watchSyncs(new Date(), stubEnqueue().fn);
    expect((await rowOf(quiet)).sync_state).toBe('done');
    expect((await rowOf(recent)).sync_state).toBe('syncing');
    expect((await rowOf(oldQuiet)).sync_state).toBe('done'); // data arrived: never "Reconnect needed"
    expect(await audits(quiet)).toEqual(['syncing>done']);
  });

  it('marks a sync done at 100 % after 10 quiet minutes, unless a history row for that number is still unprocessed', async () => {
    const quiet = await newNumber({ state: 'syncing', pct: 100 });
    const waiting = await newNumber({ state: 'syncing', pct: 100 });
    const other = await newNumber({ state: 'syncing', pct: 100 });
    const recent = await newNumber({ state: 'syncing', pct: 100 });
    for (const n of [quiet, waiting, other]) {
      await raw.query(
        `update wa_numbers set sync_last_chunk_at = now() - interval '11 minutes' where id = $1`,
        [n.numberId],
      );
    }
    await raw.query(
      `update wa_numbers set sync_last_chunk_at = now() - interval '5 minutes' where id = $1`,
      [recent.numberId],
    );
    // an unprocessed history webhook for `waiting`'s number, and one for an unrelated number
    const history = (pnid: string) => ({
      object: 'whatsapp_business_account',
      entry: [
        {
          id: '1',
          changes: [
            { field: 'history', value: { metadata: { phone_number_id: pnid }, history: [] } },
          ],
        },
      ],
    });
    const rows: string[] = [];
    for (const pnid of [waiting.phoneNumberId, '399999999999999']) {
      const id = randomUUID();
      rows.push(id);
      await raw.query(
        `insert into webhook_events (id, provider, external_id, payload) values ($1, 'meta', $2, $3)`,
        [id, randomUUID(), JSON.stringify(history(pnid))],
      );
    }
    try {
      await watchSyncs(new Date(), stubEnqueue().fn);
      expect((await rowOf(quiet)).sync_state).toBe('done');
      expect((await rowOf(other)).sync_state).toBe('done'); // another number's pending row does not hold it back
      expect((await rowOf(waiting)).sync_state).toBe('syncing');
      expect((await rowOf(recent)).sync_state).toBe('syncing');
      expect(await audits(quiet)).toEqual(['syncing>done']);
    } finally {
      await raw.query('delete from webhook_events where id = any($1::uuid[])', [rows]);
    }
  });

  it('does not mark missed a sync that received a chunk while the watchdog waited for the row', async () => {
    const n = await newNumber({ state: 'syncing', pct: 40 });
    await raw.query(
      `update wa_numbers set sync_last_chunk_at = now() - interval '13 hours' where id = $1`,
      [n.numberId],
    );
    const holder = rawClient();
    await holder.connect();
    let watching: Promise<unknown> = Promise.resolve();
    try {
      await holder.query('begin');
      await holder.query('select id from wa_numbers where id = $1 for update', [n.numberId]);
      const held = await holder.query<{ pid: number }>('select pg_backend_pid() as pid');
      const pid = held.rows[0]?.pid;
      watching = watchSyncs(new Date(), stubEnqueue().fn);
      const deadline = Date.now() + 20_000;
      let waiting = false;
      while (Date.now() < deadline) {
        const blocked = await raw.query<{ n: number }>(
          'select count(*)::int as n from pg_stat_activity where $1 = any(pg_blocking_pids(pid))',
          [pid],
        );
        if ((blocked.rows[0]?.n ?? 0) > 0) {
          waiting = true;
          break;
        }
        await new Promise((r) => setTimeout(r, 50));
      }
      expect(waiting).toBe(true);
      await holder.query(
        `update wa_numbers set sync_last_chunk_at = now(), sync_pct = 50 where id = $1`,
        [n.numberId],
      );
      await holder.query('commit');
      await watching;
      expect((await rowOf(n)).sync_state).toBe('syncing');
    } finally {
      await holder.query('rollback').catch(() => undefined);
      await holder.end();
      await watching.catch(() => undefined);
    }
  });
});
