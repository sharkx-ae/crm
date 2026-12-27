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

// M23-01: a 401 belongs to the session that sent it. It ends the session in use only if that is still the same one.
describe('a late 401 (M23-01)', () => {
  const lateClient = (current: () => string | null, release: { fn: () => void }) => {
    const onUnauthorized = vi.fn();
    const client = createApiClient({
      baseUrl: 'https://api.example.com',
      getToken: current,
      onUnauthorized,
      fetch: (async () => {
        await new Promise<void>((resolve) => {
          release.fn = resolve;
        });
        return json(errBody('UNAUTHENTICATED'), 401);
      }) as unknown as typeof fetch,
      timeoutMs: 1000,
    });
    return { client, onUnauthorized };
  };

  it('of an old session does not end the new one (a slow request open at sign-out)', async () => {
    let token: string | null = 'old';
    const release = { fn: () => {} };
    const { client, onUnauthorized } = lateClient(() => token, release);
    const pending = client.request(schema, '/slow');
    await Promise.resolve();
    await Promise.resolve();
    token = null; // signed out ...
    token = 'new'; // ... and someone signed in
    release.fn();
    await expect(pending).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  it('of the sign-out call itself (its session had already ended) does not end the next sign-in', async () => {
    let token: string | null = 'old';
    const release = { fn: () => {} };
    const { client, onUnauthorized } = lateClient(() => token, release);
    const logout = client.request(schema, '/auth/logout', { body: {} });
    await Promise.resolve();
    await Promise.resolve();
    token = null; // the phone signs out at once, without waiting for the call
    release.fn();
    await expect(logout).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
    expect(onUnauthorized).not.toHaveBeenCalled();
    token = 'next'; // and the next person's session is untouched
    expect(token).toBe('next');
  });

  it('of the session still in use ends it, as before', async () => {
    const release = { fn: () => {} };
    const { client, onUnauthorized } = lateClient(() => 'same', release);
    const pending = client.request(schema, '/slow');
    await Promise.resolve();
    await Promise.resolve();
    release.fn();
    await expect(pending).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
  });
});
