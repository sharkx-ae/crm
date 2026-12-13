import { NextRequest } from 'next/server';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { apiCall } from '../../../../../lib/api/client.ts';
import { ApiError } from '../../../../../lib/api/error.ts';
import { GET } from './route.ts';

vi.mock('../../../../../lib/api/client.ts', () => ({ apiCall: vi.fn() }));

const P = '11111111-1111-4111-8111-111111111111';
const ctx = (id = P) => ({ params: Promise.resolve({ projectId: id }) });
const req = () => new NextRequest(`http://localhost:3000/api/projects/${P}/favicon`);

beforeAll(() => {
  vi.stubEnv('APP_URL', 'http://localhost:3000');
  vi.stubEnv('API_URL', 'http://localhost:4000');
  vi.stubEnv('INTERNAL_API_TOKEN', 'x'.repeat(32));
  vi.stubEnv('APP_ENV', 'local');
  vi.stubEnv('NODE_ENV', 'test');
});

describe('GET /api/projects/[projectId]/favicon', () => {
  it('decodes the base64 and answers with the bytes, the type and a private day-long cache', async () => {
    const bytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
    vi.mocked(apiCall).mockResolvedValueOnce({
      mediaType: 'image/png',
      bytes: bytes.toString('base64'),
    });
    const res = await GET(req(), ctx());
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/png');
    expect(res.headers.get('cache-control')).toBe('private, max-age=86400');
    expect(Buffer.from(await res.arrayBuffer()).equals(bytes)).toBe(true);
  });

  it('serves an SVG sandboxed, so it cannot run if opened directly', async () => {
    vi.mocked(apiCall).mockResolvedValueOnce({
      mediaType: 'image/svg+xml',
      bytes: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>').toString('base64'),
    });
    const res = await GET(req(), ctx());
    expect(res.headers.get('content-type')).toBe('image/svg+xml');
    expect(res.headers.get('content-security-policy')).toContain('sandbox');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
  });

  it('answers 404 with an empty body when there is no icon, and for a malformed id', async () => {
    vi.mocked(apiCall).mockRejectedValueOnce(new ApiError('NOT_FOUND', 404));
    const none = await GET(req(), ctx());
    expect(none.status).toBe(404);
    expect(await none.text()).toBe('');
    expect((await GET(req(), ctx('nope'))).status).toBe(404);
  });
});
