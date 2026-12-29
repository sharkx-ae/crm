import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { createApiClient } from './client.ts';
import { ApiError } from './error.ts';

const schema = z.object({ ok: z.literal(true) });
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const errBody = (code: string, extra: object = {}) => ({ error: { code, ...extra } });

function setup(
  opts: { token?: string | null; response?: () => Response | Promise<Response> } = {},
) {
  let token = opts.token === undefined ? 'tok-1' : opts.token;
  const calls: { url: string; init: RequestInit }[] = [];
  const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init as RequestInit });
    return (opts.response ?? (() => json({ ok: true })))();
  });
  const onUnauthorized = vi.fn(() => {
    token = null;
  });
  const client = createApiClient({
    baseUrl: 'https://api.example.com/',
    getToken: () => token,
    onUnauthorized,
    fetch: fetchMock as unknown as typeof fetch,
    timeoutMs: 50,
    requestId: () => 'req-1',
  });
  return { client, calls, onUnauthorized, fetchMock };
}

const headersOf = (init: RequestInit) => init.headers as Record<string, string>;

describe('onNotFound (M10 S8)', () => {
  it('is called once for each 404 the api answers, and still throws the error', async () => {
    const onNotFound = vi.fn();
    const client = createApiClient({
      baseUrl: 'https://api.example.com',
      getToken: () => 'tok-1',
      onNotFound,
      fetch: (async () => json(errBody('NOT_FOUND'), 404)) as unknown as typeof fetch,
      requestId: () => 'req-1',
    });
    await expect(client.request(schema, '/leads/x')).rejects.toMatchObject({ status: 404 });
    expect(onNotFound).toHaveBeenCalledTimes(1);
  });

  it('is not called for other errors', async () => {
    const onNotFound = vi.fn();
    const client = createApiClient({
      baseUrl: 'https://api.example.com',
      getToken: () => 'tok-1',
      onNotFound,
      fetch: (async () => json(errBody('FORBIDDEN'), 403)) as unknown as typeof fetch,
      requestId: () => 'req-1',
    });
    await expect(client.request(schema, '/leads')).rejects.toBeInstanceOf(ApiError);
    expect(onNotFound).not.toHaveBeenCalled();
  });
});

describe('request', () => {
  it('calls /m/v1 with a Bearer token and a request id, and never the internal token', async () => {
    const { client, calls } = setup();
    await expect(client.request(schema, '/leads')).resolves.toEqual({ ok: true });
    expect(calls[0]?.url).toBe('https://api.example.com/m/v1/leads');
    expect(headersOf(calls[0]?.init as RequestInit)).toMatchObject({
      authorization: 'Bearer tok-1',
      'x-request-id': 'req-1',
    });
    expect(Object.keys(headersOf(calls[0]?.init as RequestInit))).not.toContain('x-internal-token');
  });

  it('sends JSON as POST, and leaves out the token for calls made before sign-in', async () => {
    const { client, calls } = setup();
    await client.request(schema, '/auth/sign-in', { body: { email: 'a@b.co' }, auth: false });
    const init = calls[0]?.init as RequestInit;
    expect(init.method).toBe('POST');
    expect(init.body).toBe('{"email":"a@b.co"}');
    expect(headersOf(init)['content-type']).toBe('application/json');
    expect(headersOf(init).authorization).toBeUndefined();
  });

  it('turns a CONTRACTS §7 error body into an ApiError with code, status and retry', async () => {
    const { client } = setup({
      response: () => json(errBody('RATE_LIMITED', { retryAfterSec: 30 }), 429),
    });
    await expect(client.request(schema, '/x')).rejects.toMatchObject({
      name: 'ApiError',
      kind: 'api',
      code: 'RATE_LIMITED',
      status: 429,
      retryAfterSec: 30,
    });
  });

  it('flags a response that breaks the contract, without echoing it', async () => {
    const { client } = setup({ response: () => json({ ok: 'secret-looking-value' }) });
    const error = await client.request(schema, '/x').catch((e) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ kind: 'contract', code: 'INTERNAL' });
    expect(JSON.stringify(error)).not.toContain('secret-looking-value');
  });

  it('flags an error that is not an error body, and a body that is not JSON', async () => {
    const a = setup({ response: () => json({ nope: 1 }, 500) });
    await expect(a.client.request(schema, '/x')).rejects.toMatchObject({
      kind: 'contract',
      status: 500,
    });
    const b = setup({ response: () => new Response('<html>', { status: 200 }) });
    await expect(b.client.request(schema, '/x')).rejects.toMatchObject({ kind: 'contract' });
  });

  it('maps a failed fetch to a network error', async () => {
    const { client, fetchMock } = setup();
    fetchMock.mockRejectedValueOnce(new TypeError('Network request failed'));
    await expect(client.request(schema, '/x')).rejects.toMatchObject({
      kind: 'network',
      status: 0,
    });
  });

  it('times out with its own kind', async () => {
    const { client } = setup({
      response: () => new Promise<Response>(() => undefined),
    });
    // the mock never answers, and honours abort through the signal the client passes
    const aborting = createApiClient({
      baseUrl: 'https://api.example.com',
      getToken: () => null,
      timeoutMs: 10,
      fetch: ((_: unknown, init: RequestInit) =>
        new Promise((_res, rej) => {
          init.signal?.addEventListener('abort', () => rej(new Error('aborted')));
        })) as unknown as typeof fetch,
    });
    await expect(aborting.request(schema, '/slow')).rejects.toMatchObject({ kind: 'timeout' });
    void client;
  });

  it('handles 204 with a schema that accepts nothing', async () => {
    const { client } = setup({ response: () => new Response(null, { status: 204 }) });
    await expect(
      client.request(z.undefined(), '/x', { method: 'DELETE' }),
    ).resolves.toBeUndefined();
  });
});

describe('expired session', () => {
  it('calls onUnauthorized once for parallel 401s that carried the same token', async () => {
    const { client, onUnauthorized } = setup({
      response: () => json(errBody('UNAUTHENTICATED'), 401),
    });
    const results = await Promise.allSettled([
      client.request(schema, '/a'),
      client.request(schema, '/b'),
      client.request(schema, '/c'),
    ]);
    expect(results.every((r) => r.status === 'rejected')).toBe(true);
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
  });

  it('does not sign anyone out for a 401 on a call made without a session (wrong password)', async () => {
    const { client, onUnauthorized } = setup({
      response: () => json(errBody('UNAUTHENTICATED'), 401),
    });
    await expect(
      client.request(schema, '/auth/sign-in', { body: {}, auth: false }),
    ).rejects.toMatchObject({
      code: 'UNAUTHENTICATED',
    });
    expect(onUnauthorized).not.toHaveBeenCalled();
  });
});

// M23-01, M23-16, M23-17: an answer belongs to the session that sent the request. When the token in use is no longer the
// one it was sent with (a sign-out, or another sign-in, while it was open) the answer is dropped, success or error, with
// a "stale" error that no screen shows, and it never ends the session in use.
describe('an answer for a session that is no longer in use (stale)', () => {
  const held = (status: number, body: unknown, current: { token: string | null }) => {
    const release = { fn: () => {} };
    const onUnauthorized = vi.fn();
    const onNotFound = vi.fn();
    const client = createApiClient({
      baseUrl: 'https://api.example.com',
      getToken: () => current.token,
      onUnauthorized,
      onNotFound,
      fetch: (async () => {
        await new Promise<void>((resolve) => {
          release.fn = resolve;
        });
        return json(body, status);
      }) as unknown as typeof fetch,
      timeoutMs: 1000,
    });
    const tick = async () => {
      await Promise.resolve();
      await Promise.resolve();
    };
    return { client, release, onUnauthorized, onNotFound, tick };
  };
  const stale = { kind: 'stale' };

  it('drops a success answer after a sign-out and a sign-in of another person', async () => {
    const cur = { token: 'old' as string | null };
    const h = held(200, { ok: true }, cur);
    const req = h.client.request(schema, '/slow');
    await h.tick();
    cur.token = null;
    cur.token = 'other-person';
    h.release.fn();
    await expect(req).rejects.toMatchObject(stale);
  });

  it('drops a success answer after the same person signed out and in again (a new token)', async () => {
    const cur = { token: 'first' as string | null };
    const h = held(200, { ok: true }, cur);
    const req = h.client.request(schema, '/slow');
    await h.tick();
    cur.token = null;
    cur.token = 'second';
    h.release.fn();
    await expect(req).rejects.toMatchObject(stale);
  });

  it('drops an error answer too, and reports no 404 and no 401 for it', async () => {
    for (const [status, code] of [
      [401, 'UNAUTHENTICATED'],
      [404, 'NOT_FOUND'],
      [500, 'INTERNAL'],
    ] as const) {
      const cur = { token: 'old' as string | null };
      const h = held(status, errBody(code), cur);
      const req = h.client.request(schema, '/slow');
      await h.tick();
      cur.token = 'new';
      h.release.fn();
      await expect(req).rejects.toMatchObject(stale);
      expect(h.onUnauthorized).not.toHaveBeenCalled();
      expect(h.onNotFound).not.toHaveBeenCalled();
    }
  });

  it('drops the answer of the sign-out call itself, which the phone does not wait for', async () => {
    const cur = { token: 'old' as string | null };
    const h = held(401, errBody('UNAUTHENTICATED'), cur);
    const logout = h.client.request(schema, '/auth/logout', { body: {} });
    await h.tick();
    cur.token = null;
    h.release.fn();
    await expect(logout).rejects.toMatchObject(stale);
    expect(h.onUnauthorized).not.toHaveBeenCalled();
  });

  it('still answers a call whose token is the one in use, and still ends the session on its own 401', async () => {
    const cur = { token: 'same' as string | null };
    const ok = held(200, { ok: true }, cur);
    const req = ok.client.request(schema, '/slow');
    await ok.tick();
    ok.release.fn();
    await expect(req).resolves.toEqual({ ok: true });

    const gone = held(401, errBody('UNAUTHENTICATED'), cur);
    const expired = gone.client.request(schema, '/slow');
    await gone.tick();
    gone.release.fn();
    await expect(expired).rejects.toMatchObject({ code: 'UNAUTHENTICATED', kind: 'api' });
    expect(gone.onUnauthorized).toHaveBeenCalledTimes(1);
  });

  it('keeps sign-in working: a call made without a session is never stale', async () => {
    const cur = { token: null as string | null };
    const h = held(200, { ok: true }, cur);
    const login = h.client.request(schema, '/auth/login', { body: {}, auth: false });
    await h.tick();
    cur.token = 'pending'; // another call set the pending token meanwhile
    h.release.fn();
    await expect(login).resolves.toEqual({ ok: true });
  });

  it('keeps the code step working: the pending token is still the one in use when its answer arrives', async () => {
    const cur = { token: 'pending' as string | null };
    const h = held(200, { ok: true }, cur);
    const verify = h.client.request(schema, '/auth/code/verify', { body: {} });
    await h.tick();
    h.release.fn(); // the app swaps in the real token only after this answer
    await expect(verify).resolves.toEqual({ ok: true });
  });
});

// M23-04: the time limit runs until the whole answer is read, not only until its first part arrives.
describe('the time limit (M23-04)', () => {
  // An answer whose headers arrive at once and whose body never ends, as on a connection that drops mid-answer.
  const hanging = (signal: AbortSignal | null | undefined) =>
    new Response(
      new ReadableStream({
        start(controller) {
          signal?.addEventListener('abort', () => controller.error(new DOMException('aborted')));
        },
      }) as unknown as ConstructorParameters<typeof Response>[0],
      { status: 200, headers: { 'content-type': 'application/json' } },
    );

  it('ends a call whose body never finishes, as a timeout the screen can retry', async () => {
    const client = createApiClient({
      baseUrl: 'https://api.example.com',
      getToken: () => 'tok',
      fetch: (async (_url: unknown, init?: RequestInit) =>
        hanging(init?.signal)) as unknown as typeof fetch,
      timeoutMs: 100,
    });
    await expect(client.request(schema, '/slow')).rejects.toMatchObject({
      kind: 'timeout',
    });
  });

  it('still reads a body that finishes in time', async () => {
    const client = createApiClient({
      baseUrl: 'https://api.example.com',
      getToken: () => 'tok',
      fetch: (async () => json({ ok: true })) as unknown as typeof fetch,
      timeoutMs: 100,
    });
    await expect(client.request(schema, '/fast')).resolves.toEqual({ ok: true });
  });
});
