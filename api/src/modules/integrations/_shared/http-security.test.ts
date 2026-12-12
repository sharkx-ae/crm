import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { resendTransport } from '../../../lib/email/transports.ts';
import {
  CircuitBreaker,
  jsonFetch,
  MAX_RESPONSE_BYTES,
  mapWithConcurrency,
  parseMetaUsageRetrySec,
  parseRetryAfterSec,
  readBoundedText,
} from './http.ts';

// F15e-02 & F15g-16: outbound platform HTTP resilience, streaming byte cap, Retry-After, and circuit breaker.
describe('jsonFetch security hardening (F15e-02)', () => {
  const schema = z.object({ ok: z.boolean() });
  const toErr = (f: { kind: string; retryAfterSec?: number | null }) =>
    Object.assign(new Error(f.kind), { retryAfterSec: f.retryAfterSec ?? null });

  it('sets redirect: error on every outbound fetch', async () => {
    let seenRedirect: RequestInit['redirect'];
    const out = await jsonFetch(schema, 'https://api.example.test/v1', { method: 'GET' }, toErr, {
      fetch: async (_url, init) => {
        seenRedirect = init.redirect;
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      },
    });
    expect(out).toEqual({ ok: true });
    expect(seenRedirect).toBe('error');
  });

  it('rejects responses whose Content-Length exceeds MAX_RESPONSE_BYTES', async () => {
    await expect(
      jsonFetch(schema, 'https://api.example.test/v1', { method: 'GET' }, toErr, {
        fetch: async () =>
          new Response(JSON.stringify({ ok: true }), {
            status: 200,
            headers: { 'content-length': String(MAX_RESPONSE_BYTES + 1) },
          }),
      }),
    ).rejects.toThrow('unavailable');
  });

  it('aborts streaming reads immediately once maxBytes is exceeded', async () => {
    let chunksPulled = 0;
    let cancelled = false;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        chunksPulled += 1;
        controller.enqueue(new Uint8Array(64).fill(65));
        if (chunksPulled >= 10) controller.close();
      },
      cancel() {
        cancelled = true;
      },
    });
    const res = new Response(stream, { status: 200 });
    await expect(readBoundedText(res, 100)).rejects.toThrow('response_too_large');
    expect(cancelled).toBe(true);
    expect(chunksPulled).toBeLessThanOrEqual(3);
  });

  it('parses Retry-After (seconds and HTTP-date) and propagates retryAfterSec on 429/503', async () => {
    const now = Date.UTC(2026, 11, 12, 0, 0, 0);
    expect(parseRetryAfterSec(new Headers({ 'retry-after': '45' }), now)).toBe(45);
    expect(
      parseRetryAfterSec(new Headers({ 'retry-after': new Date(now + 90_000).toUTCString() }), now),
    ).toBe(90);

    try {
      await jsonFetch(schema, 'https://api.example.test/v1', { method: 'GET' }, toErr, {
        fetch: async () =>
          new Response(JSON.stringify({ error: 'rate' }), {
            status: 429,
            headers: { 'retry-after': '120' },
          }),
      });
      expect.unreachable('should throw');
    } catch (err) {
      expect((err as { retryAfterSec?: number | null }).retryAfterSec).toBe(120);
    }
  });

  it('parses Meta X-Business-Use-Case-Usage and X-App-Usage headers', () => {
    expect(
      parseMetaUsageRetrySec(
        new Headers({
          'x-business-use-case-usage': JSON.stringify({
            '123': [{ call_count: 96, total_cputime: 10, total_time: 10 }],
          }),
        }),
      ),
    ).toBe(60);
    expect(
      parseMetaUsageRetrySec(
        new Headers({
          'x-business-use-case-usage': JSON.stringify({
            '123': [{ estimated_time_to_regain_access: 5 }],
          }),
        }),
      ),
    ).toBe(300);
    expect(
      parseMetaUsageRetrySec(
        new Headers({
          'x-app-usage': JSON.stringify({ call_count: 100, total_cputime: 10, total_time: 10 }),
        }),
      ),
    ).toBe(120);
    expect(
      parseMetaUsageRetrySec(
        new Headers({
          'x-app-usage': JSON.stringify({ call_count: 20, total_cputime: 10, total_time: 10 }),
        }),
      ),
    ).toBeNull();
  });

  it('transitions CircuitBreaker closed -> open -> half_open -> closed', async () => {
    let now = 1_000;
    const breaker = new CircuitBreaker({ threshold: 2, openMs: 30_000, now: () => now });
    expect(breaker.state()).toBe('closed');
    breaker.recordFailure();
    expect(breaker.state()).toBe('closed');
    breaker.recordFailure();
    expect(breaker.state()).toBe('open');
    expect(breaker.allow()).toBe(false);

    // Fail-fast in jsonFetch without calling fetch
    let called = false;
    await expect(
      jsonFetch(schema, 'https://api.example.test/v1', { method: 'GET' }, toErr, {
        circuit: breaker,
        fetch: async () => {
          called = true;
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        },
      }),
    ).rejects.toThrow('unavailable');
    expect(called).toBe(false);

    // After openMs, transitions to half_open and allows one probe
    now += 30_001;
    expect(breaker.state()).toBe('half_open');
    const out = await jsonFetch(schema, 'https://api.example.test/v1', { method: 'GET' }, toErr, {
      circuit: breaker,
      fetch: async () => new Response(JSON.stringify({ ok: true }), { status: 200 }),
    });
    expect(out).toEqual({ ok: true });
    expect(breaker.state()).toBe('closed');
  });

  it('bounds concurrency in mapWithConcurrency', async () => {
    let active = 0;
    let maxActive = 0;
    const items = Array.from({ length: 12 }, (_, i) => i);
    const out = await mapWithConcurrency(items, 5, async (n) => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      await new Promise((r) => setTimeout(r, 5));
      active -= 1;
      return n * 2;
    });
    expect(maxActive).toBeLessThanOrEqual(5);
    expect(out).toEqual(items.map((n) => n * 2));
  });

  it('retries transient 503 in resendTransport with redirect: error', async () => {
    let calls = 0;
    let seenRedirect: RequestInit['redirect'];
    const transport = resendTransport('re_test', {
      retries: 2,
      retryBaseMs: 1,
      sleep: async () => {},
      fetch: async (_url, init) => {
        calls += 1;
        seenRedirect = init.redirect;
        if (calls === 1) return new Response('busy', { status: 503 });
        return new Response(JSON.stringify({ id: 'msg_1' }), { status: 200 });
      },
    });
    await transport.send({
      from: 'noreply@example.test',
      to: 'user@example.test',
      subject: 'Code',
      text: '123456',
      html: '<p>123456</p>',
    });
    expect(calls).toBe(2);
    expect(seenRedirect).toBe('error');
  });
});
