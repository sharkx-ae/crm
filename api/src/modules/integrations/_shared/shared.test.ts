import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  EXPIRY_WARN_DAYS,
  healthOfExpiry,
  isQuietNote,
  QUIET_DAYS,
  quietHealth,
  worstOf,
} from './health.ts';
import { fetcher, type HttpFailure, jsonFetch, parseJsonExact } from './http.ts';

// F9a: the pure parts of _shared. (The database helpers in leads.ts are proven through the adapter contract test.)

class Boom extends Error {
  readonly failure: HttpFailure;
  constructor(failure: HttpFailure) {
    super('boom');
    this.failure = failure;
  }
}
const toError = (f: HttpFailure) => new Boom(f);
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const schema = z.object({ ok: z.literal(true) });

const call = async (answer: () => Promise<Response>, timeoutMs?: number) => {
  const net = fetcher();
  net.set(answer);
  return jsonFetch(schema, 'https://x.test/a', { method: 'GET' }, toError, {
    fetch: net.fetch,
    ...(timeoutMs ? { timeoutMs } : {}),
  }).catch((e: unknown) => e);
};

describe('jsonFetch', () => {
  it('returns the parsed body', async () => {
    expect(await call(async () => reply(200, { ok: true, extra: 1 }))).toEqual({ ok: true });
  });

  it('a network failure and a 5xx are unavailable (worth a retry)', async () => {
    const down = (await call(async () => Promise.reject(new Error('socket')))) as Boom;
    expect(down.failure).toEqual({ kind: 'unavailable', status: null, body: undefined });
    const five = (await call(async () => reply(503, {}))) as Boom;
    expect(five.failure).toMatchObject({ kind: 'unavailable', status: 503 });
  });

  it('a refusal is rejected, with the platform body for its own error code', async () => {
    const out = (await call(async () => reply(401, { code: 40105 }))) as Boom;
    expect(out.failure).toEqual({ kind: 'rejected', status: 401, body: { code: 40105 } });
  });

  it('a body that does not match the schema is unavailable, never trusted', async () => {
    const out = (await call(async () => reply(200, { ok: false }))) as Boom;
    expect(out.failure).toMatchObject({ kind: 'unavailable', status: null });
  });

  it('a call that outlives the timeout is unavailable', async () => {
    const slow = (init: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(new Error('aborted')));
      });
    const net = fetcher();
    net.set((_url, init) => slow(init));
    const out = (await jsonFetch(schema, 'https://x.test/a', {}, toError, {
      fetch: net.fetch,
      timeoutMs: 20,
    }).catch((e: unknown) => e)) as Boom;
    expect(out.failure.kind).toBe('unavailable');
  });

  it('keeps a 64-bit id exact, and does not touch numbers written inside strings', async () => {
    const wide = z.object({ id: z.string(), note: z.string() });
    const net = fetcher();
    net.set(
      async () =>
        new Response('{"id":7300000000000000001,"note":"id 7300000000000000001"}', { status: 200 }),
    );
    await expect(
      jsonFetch(wide, 'https://x.test/a', {}, toError, { fetch: net.fetch }),
    ).resolves.toEqual({
      id: '7300000000000000001',
      note: 'id 7300000000000000001',
    });
    expect(parseJsonExact('{"n":15}')).toEqual({ n: 15 });
  });

  it('a fetcher can be reset to the real fetch', () => {
    const net = fetcher();
    net.set(async () => reply(200, {}));
    net.set(undefined);
    expect(typeof net.fetch).toBe('function');
  });
});

describe('quietHealth and healthOfExpiry', () => {
  const now = new Date('2026-12-02T00:00:00Z');
  const daysAgo = (n: number) => new Date(now.getTime() - n * 86_400_000);

  it('asks for attention after 14 quiet days, counted from the last lead, else from creation', () => {
    expect(QUIET_DAYS).toBe(14);
    expect(quietHealth(daysAgo(13), daysAgo(90), now)).toEqual({ status: 'connected', note: null });
    expect(quietHealth(daysAgo(15), daysAgo(90), now)).toEqual({
      status: 'needs_attention',
      note: 'no_leads_14_days',
    });
    expect(quietHealth(null, daysAgo(20), now).status).toBe('needs_attention');
    expect(quietHealth(null, daysAgo(2), now).status).toBe('connected');
    expect(quietHealth(daysAgo(4), daysAgo(90), now, 3).note).toBe('no_leads_3_days');
  });

  it('keeps the expiry rules of F5 (7 days warns, past expiry breaks)', () => {
    expect(EXPIRY_WARN_DAYS).toBe(7);
    expect(healthOfExpiry(null, now).status).toBe('connected');
    expect(healthOfExpiry(new Date(now.getTime() + 3 * 86_400_000), now).status).toBe(
      'needs_attention',
    );
    expect(healthOfExpiry(daysAgo(1), now)).toEqual({ status: 'broken', note: 'token_expired' });
  });
});

describe('a quiet connection (R20 S3)', () => {
  it('knows its own note, whatever the number of days', () => {
    expect(isQuietNote('no_leads_14_days')).toBe(true);
    expect(isQuietNote('no_leads_30_days')).toBe(true);
    for (const note of [null, 'webhook_errors', 'expires_in_5_days', 'no_leads__days']) {
      expect(isQuietNote(note)).toBe(false);
    }
  });

  it('comes last among the needs-attention reasons, and still before connected', () => {
    const quiet = { status: 'needs_attention' as const, note: 'no_leads_14_days' };
    const hooks = { status: 'needs_attention' as const, note: 'webhook_errors' };
    const fine = { status: 'connected' as const, note: null };
    const broken = { status: 'broken' as const, note: 'token_expired' };
    expect(worstOf([quiet, hooks])).toBe(hooks);
    expect(worstOf([hooks, quiet])).toBe(hooks);
    expect(worstOf([fine, quiet])).toBe(quiet);
    expect(worstOf([quiet, broken])).toBe(broken);
  });
});
