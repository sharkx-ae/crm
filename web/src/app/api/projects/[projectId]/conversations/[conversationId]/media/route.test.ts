import { NextRequest } from 'next/server';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiCall } from '../../../../../../../lib/api/client.ts';
import { ApiError } from '../../../../../../../lib/api/error.ts';
import { POST } from './route.ts';

vi.mock('../../../../../../../lib/api/client.ts', () => ({ apiCall: vi.fn() }));

const P = '11111111-1111-4111-8111-111111111111';
const C = '22222222-2222-4222-8222-222222222222';
const R = '33333333-3333-4333-8333-333333333333';
const MAX = 16 * 1024 * 1024;
const ctx = (projectId = P, conversationId = C) => ({
  params: Promise.resolve({ projectId, conversationId }),
});

function upload(
  body: BodyInit | null,
  query = `clientRequestId=${R}&fileName=Brochure.pdf`,
  headers: HeadersInit = {},
): NextRequest {
  return new NextRequest(
    `http://localhost:3000/api/projects/${P}/conversations/${C}/media?${query}`,
    {
      method: 'POST',
      headers: {
        'sec-fetch-site': 'same-origin',
        'content-type': 'application/octet-stream',
        ...headers,
      },
      body,
      duplex: 'half',
    } as unknown as NonNullable<ConstructorParameters<typeof NextRequest>[1]>,
  );
}

beforeAll(() => {
  vi.stubEnv('APP_URL', 'http://localhost:3000');
  vi.stubEnv('API_URL', 'http://localhost:4000');
  vi.stubEnv('INTERNAL_API_TOKEN', 'x'.repeat(32));
  vi.stubEnv('APP_ENV', 'local');
  vi.stubEnv('NODE_ENV', 'test');
});
beforeEach(() => vi.mocked(apiCall).mockReset());

describe('POST /api/projects/[projectId]/conversations/[conversationId]/media', () => {
  it('passes the raw bytes and the query to the api and answers its result, never cached', async () => {
    vi.mocked(apiCall).mockResolvedValueOnce({ messageId: C, status: 'pending', duplicate: false });
    const res = await POST(
      upload('%PDF-1.7', `clientRequestId=${R}&fileName=A%20b.pdf&caption=Hi`),
      ctx(),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect(await res.json()).toMatchObject({ messageId: C, status: 'pending' });
    const [, path, init] = vi.mocked(apiCall).mock.calls[0] as unknown as [
      unknown,
      string,
      { bytes: Uint8Array; method: string },
    ];
    expect(path).toContain(`/projects/${P}/whatsapp/conversations/${C}/media?`);
    expect(new URL(path, 'http://x').searchParams.get('caption')).toBe('Hi');
    expect(new URL(path, 'http://x').searchParams.get('fileName')).toBe('A b.pdf');
    expect(init.method).toBe('POST');
    expect(Buffer.from(init.bytes).toString()).toBe('%PDF-1.7');
  });

  it('refuses a cross-site request before reading anything', async () => {
    const res = await POST(upload('x', undefined, { 'sec-fetch-site': 'cross-site' }), ctx());
    expect(res.status).toBe(403);
    expect(apiCall).not.toHaveBeenCalled();
  });

  it('rejects a Content-Length over 16 MB, and an empty body, without calling the api', async () => {
    const big = await POST(upload('x', undefined, { 'content-length': String(MAX + 1) }), ctx());
    expect(big.status).toBe(422);
    expect(await big.json()).toMatchObject({
      error: { details: { field: 'file', reason: 'too_large' } },
    });
    const empty = await POST(upload(null), ctx());
    expect(empty.status).toBe(422);
    expect(await empty.json()).toMatchObject({ error: { details: { reason: 'empty' } } });
    expect(apiCall).not.toHaveBeenCalled();
  });

  it('rejects a missing request id or file name, and bad ids in the path', async () => {
    expect((await POST(upload('x', 'fileName=a.pdf'), ctx())).status).toBe(422);
    expect((await POST(upload('x', `clientRequestId=${R}`), ctx())).status).toBe(422);
    expect((await POST(upload('x'), ctx('nope'))).status).toBe(404);
    expect(apiCall).not.toHaveBeenCalled();
  });

  it('shows the api answer as it is: 404 for another client, 409 with the reason, 401 signed out', async () => {
    vi.mocked(apiCall).mockRejectedValueOnce(new ApiError('NOT_FOUND', 404));
    expect((await POST(upload('x'), ctx())).status).toBe(404);
    vi.mocked(apiCall).mockRejectedValueOnce(
      new ApiError('CONFLICT', 409, { details: { reason: 'window_closed' } }),
    );
    const closed = await POST(upload('x'), ctx());
    expect(closed.status).toBe(409);
    expect(await closed.json()).toMatchObject({ error: { details: { reason: 'window_closed' } } });
    vi.mocked(apiCall).mockRejectedValueOnce(new ApiError('UNAUTHENTICATED', 401));
    expect((await POST(upload('x'), ctx())).status).toBe(401);
    vi.mocked(apiCall).mockRejectedValueOnce(new Error('boom'));
    expect((await POST(upload('x'), ctx())).status).toBe(500);
  });
});
