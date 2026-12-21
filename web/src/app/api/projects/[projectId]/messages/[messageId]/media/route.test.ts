import { NextRequest } from 'next/server';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { apiCall } from '../../../../../../../lib/api/client.ts';
import { ApiError } from '../../../../../../../lib/api/error.ts';
import { GET } from './route.ts';

vi.mock('../../../../../../../lib/api/client.ts', () => ({ apiCall: vi.fn() }));

const P = '11111111-1111-4111-8111-111111111111';
const M = '22222222-2222-4222-8222-222222222222';
const ctx = (projectId = P, messageId = M) => ({
  params: Promise.resolve({ projectId, messageId }),
});
const req = () => new NextRequest(`http://localhost:3000/api/projects/${P}/messages/${M}/media`);

beforeAll(() => {
  vi.stubEnv('APP_URL', 'http://localhost:3000');
  vi.stubEnv('API_URL', 'http://localhost:4000');
  vi.stubEnv('INTERNAL_API_TOKEN', 'x'.repeat(32));
  vi.stubEnv('APP_ENV', 'local');
  vi.stubEnv('NODE_ENV', 'test');
});

describe('GET /api/projects/[projectId]/messages/[messageId]/media', () => {
  it('answers with the bytes, the stored type, no-store and nosniff', async () => {
    const bytes = Buffer.from([0xff, 0xd8, 0xff, 1, 2, 3]);
    vi.mocked(apiCall).mockResolvedValueOnce({
      mediaType: 'image/jpeg',
      bytes: bytes.toString('base64'),
    });
    const res = await GET(req(), ctx());
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/jpeg');
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('content-security-policy')).toContain('sandbox');
    expect(Buffer.from(await res.arrayBuffer()).equals(bytes)).toBe(true);
  });

  it('answers 404 with an empty body, still no-store, when the api has no photo for this person', async () => {
    vi.mocked(apiCall).mockRejectedValueOnce(new ApiError('NOT_FOUND', 404));
    const none = await GET(req(), ctx());
    expect(none.status).toBe(404);
    expect(none.headers.get('cache-control')).toBe('private, no-store');
    expect(await none.text()).toBe('');
    const bad = await GET(req(), ctx('nope'));
    expect(bad.status).toBe(404);
  });

  it('answers 401 for a signed-out visitor and 502 when the api is down', async () => {
    vi.mocked(apiCall).mockRejectedValueOnce(new ApiError('UNAUTHENTICATED', 401));
    expect((await GET(req(), ctx())).status).toBe(401);
    vi.mocked(apiCall).mockRejectedValueOnce(new ApiError('INTERNAL', 502));
    expect((await GET(req(), ctx())).status).toBe(502);
  });
});
