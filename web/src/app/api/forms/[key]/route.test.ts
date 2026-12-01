import { NextRequest } from 'next/server';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { OPTIONS, POST } from './route.ts';

const KEY = 'a'.repeat(43);
const MAX = 32 * 1024;

beforeAll(() => {
  vi.stubEnv('APP_URL', 'http://localhost:3000');
  vi.stubEnv('API_URL', 'http://localhost:4000');
  vi.stubEnv('INTERNAL_API_TOKEN', 'x'.repeat(32));
  vi.stubEnv('APP_ENV', 'local');
  vi.stubEnv('NODE_ENV', 'test');
});

function formRequest(body: BodyInit | null, extra?: HeadersInit): NextRequest {
  return new NextRequest(`http://localhost:3000/api/forms/${KEY}`, {
    method: 'POST',
    headers: { origin: 'https://clinic.test', 'content-type': 'text/plain', ...extra },
    body,
    // Node requires duplex when the body is a stream.
    duplex: 'half',
  } as unknown as NonNullable<ConstructorParameters<typeof NextRequest>[1]>);
}

describe('public form route', () => {
  it('answers the preflight with a ten-minute cache', () => {
    const res = OPTIONS(
      new NextRequest(`http://localhost:3000/api/forms/${KEY}`, {
        method: 'OPTIONS',
        headers: { origin: 'https://clinic.test' },
      }),
    );
    expect(res.status).toBe(204);
    expect(res.headers.get('access-control-max-age')).toBe('600');
    expect(res.headers.get('access-control-allow-methods')).toContain('POST');
    expect(res.headers.get('access-control-allow-headers')).toBe('content-type');
    expect(res.headers.get('vary')).toBe('origin');
  });

  it.each([200, 404, 500])('returns an empty 204 when the api answers %s', async (status) => {
    const fetchMock = vi.fn(
      async () => new Response(JSON.stringify({ secret: 'do-not-leak', ok: true }), { status }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const errors: string[] = [];
    vi.spyOn(console, 'error').mockImplementation((line: unknown) => {
      errors.push(String(line));
    });
    const res = await POST(formRequest('{"name":"Ada"}'), {
      params: Promise.resolve({ key: KEY }),
    });
    expect(res.status).toBe(204);
    expect(await res.text()).toBe('');
    expect(JSON.stringify(errors)).not.toContain('do-not-leak');
    expect(JSON.stringify(errors)).not.toContain(KEY);
    vi.unstubAllGlobals();
  });

  it('refuses a Content-Length over 32 KiB without forwarding', async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const res = await POST(formRequest('ok', { 'content-length': String(MAX + 1) }), {
      params: Promise.resolve({ key: KEY }),
    });
    expect(res.status).toBe(204);
    expect(fetchMock).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it('forwards a body of exactly 32 KiB and drops one byte more', async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const exact = await POST(formRequest('x'.repeat(MAX)), {
      params: Promise.resolve({ key: KEY }),
    });
    expect(exact.status).toBe(204);
    expect(fetchMock).toHaveBeenCalledOnce();
    fetchMock.mockClear();
    const over = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('x'.repeat(MAX + 1)));
        controller.close();
      },
    });
    const res = await POST(formRequest(over), { params: Promise.resolve({ key: KEY }) });
    expect(res.status).toBe(204);
    expect(fetchMock).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});
