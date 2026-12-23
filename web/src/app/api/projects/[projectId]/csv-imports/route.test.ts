import { NextRequest } from 'next/server';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { apiCall } from '../../../../../lib/api/client.ts';
import { POST } from './route.ts';

vi.mock('../../../../../lib/api/client.ts', () => ({ apiCall: vi.fn() }));

const PROJECT = '11111111-1111-4111-8111-111111111111';
const MAX = 5 * 1024 * 1024;

beforeAll(() => {
  vi.stubEnv('APP_URL', 'http://localhost:3000');
  vi.stubEnv('API_URL', 'http://localhost:4000');
  vi.stubEnv('INTERNAL_API_TOKEN', 'x'.repeat(32));
  vi.stubEnv('APP_ENV', 'local');
  vi.stubEnv('NODE_ENV', 'test');
});

function upload(body: BodyInit | null, extra?: HeadersInit): NextRequest {
  return new NextRequest(`http://localhost:3000/api/projects/${PROJECT}/csv-imports`, {
    method: 'POST',
    headers: { 'sec-fetch-site': 'same-origin', 'content-type': 'text/plain', ...extra },
    body,
    duplex: 'half',
  } as unknown as NonNullable<ConstructorParameters<typeof NextRequest>[1]>);
}

describe('csv upload route', () => {
  it('rejects a Content-Length over 5 MiB without calling the api', async () => {
    vi.mocked(apiCall).mockClear();
    const res = await POST(upload('name\nAda', { 'content-length': String(MAX + 1) }), {
      params: Promise.resolve({ projectId: PROJECT }),
    });
    expect(res.status).toBe(422);
    expect(await res.json()).toMatchObject({ error: { details: { reason: 'file_too_large' } } });
    expect(apiCall).not.toHaveBeenCalled();
  });

  it('accepts exactly 5 MiB and rejects one byte more when the length is unknown', async () => {
    vi.mocked(apiCall).mockResolvedValue({
      uploadId: '22222222-2222-4222-8222-222222222222',
      headers: ['name'],
      sample: ['Ada'],
      suggested: {},
      rowCount: 1,
    });
    const exact = await POST(upload('x'.repeat(MAX)), {
      params: Promise.resolve({ projectId: PROJECT }),
    });
    expect(exact.status).toBe(200);
    expect(apiCall).toHaveBeenCalledOnce();
    // Forwarded as raw bytes (CSV or Excel), never decoded to text here.
    const init = vi.mocked(apiCall).mock.calls[0]?.[2] as { bytes?: Uint8Array; text?: string };
    expect(init.bytes?.byteLength).toBe(MAX);
    expect(init.text).toBeUndefined();
    vi.mocked(apiCall).mockClear();
    const over = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('x'.repeat(MAX + 1)));
        controller.close();
      },
    });
    const res = await POST(upload(over), { params: Promise.resolve({ projectId: PROJECT }) });
    expect(res.status).toBe(422);
    expect(apiCall).not.toHaveBeenCalled();
  });

  it('passes an Excel file through byte for byte and refuses an empty body', async () => {
    vi.mocked(apiCall).mockClear();
    const xlsx = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0xff, 0x00, 0x80]);
    await POST(upload(xlsx, { 'content-type': 'application/octet-stream' }), {
      params: Promise.resolve({ projectId: PROJECT }),
    });
    const init = vi.mocked(apiCall).mock.calls[0]?.[2] as { bytes?: Uint8Array };
    expect([...(init.bytes ?? [])]).toEqual([...xlsx]);
    vi.mocked(apiCall).mockClear();
    const empty = await POST(upload(''), { params: Promise.resolve({ projectId: PROJECT }) });
    expect(empty.status).toBe(422);
    expect(await empty.json()).toMatchObject({ error: { details: { reason: 'empty' } } });
    expect(apiCall).not.toHaveBeenCalled();
  });

  it('rejects a non-UUID projectId (path traversal) and sends cache-control: no-store (F15e-01)', async () => {
    vi.mocked(apiCall).mockClear();
    const res = await POST(upload('name\nAda'), {
      params: Promise.resolve({ projectId: '../../audit' }),
    });
    expect(res.status).toBe(422);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(apiCall).not.toHaveBeenCalled();
  });
});
