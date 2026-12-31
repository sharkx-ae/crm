import { NextRequest } from 'next/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import leads from '../../../../../messages/en/leads.json';
import { GET } from './route.ts';

// R20 S1: the web side of a large export. The api hands out keyset pages; the person gets one file.
vi.mock('next/headers', () => ({
  headers: async () => new Headers(),
  cookies: async () => ({ get: () => ({ value: 'session-token' }) }),
}));
vi.mock('../../../../lib/session.ts', () => ({ getSession: async () => ({ stage: 'active' }) }));
vi.mock('../../../../lib/data/projects.ts', () => ({ getProject: async () => ({ name: 'Acme' }) }));

const PROJECT = '11111111-1111-4111-8111-111111111111';
const ID = '22222222-2222-4222-8222-222222222222';

beforeAll(() => {
  vi.stubEnv('APP_URL', 'http://localhost:3000');
  vi.stubEnv('API_URL', 'http://localhost:4000');
  vi.stubEnv('INTERNAL_API_TOKEN', 'x'.repeat(32));
  vi.stubEnv('APP_ENV', 'local');
  vi.stubEnv('NODE_ENV', 'test');
});
afterAll(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const row = (name: string) => ({
  name,
  phone: null,
  email: null,
  source: 'website',
  campaign: null,
  status: 'new',
  reason: null,
  ownerName: null,
  receivedAt: '2026-12-28T10:00:00.000Z',
});
const cursor = (n: number) => ({ createdAt: `2026-12-28T10:00:00.00000${n}Z`, id: ID });
const page = (name: string, nextCursor: ReturnType<typeof cursor> | null) =>
  Response.json({ view: 'staff', rows: [row(name)], nextCursor });

const download = () =>
  GET(
    new NextRequest(`http://localhost:3000/api/export/leads?projectId=${PROJECT}`, {
      headers: { 'sec-fetch-site': 'same-origin' },
    }),
    { params: Promise.resolve({ kind: 'leads' }) },
  );

describe('GET /api/export/leads', () => {
  it('answers more than 10,000 leads with the "too many" message and no file', async () => {
    const refusal = { code: 'VALIDATION', details: { reason: 'too_many', max: 10_000 } };
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>().mockResolvedValue(Response.json({ error: refusal }, { status: 422 })),
    );
    const res = await download();
    expect(res.status).toBe(422);
    expect(res.headers.get('content-disposition')).toBeNull();
    expect(await res.text()).toBe(leads.export.tooLarge);
  });

  it('joins three pages into one file with one header line', async () => {
    const api = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(page('Ada', cursor(3)))
      .mockResolvedValueOnce(page('Bea', cursor(2)))
      .mockResolvedValueOnce(page('Cal', null));
    vi.stubGlobal('fetch', api);

    const res = await download();

    expect(res.status).toBe(200);
    const lines = (await res.text()).split(/\r?\n/).filter(Boolean);
    expect(lines).toHaveLength(4);
    expect(lines.filter((line) => line.includes('Name'))).toEqual([lines[0]]);
    expect(lines.slice(1).map((line) => /Ada|Bea|Cal/.exec(line)?.[0])).toEqual([
      'Ada',
      'Bea',
      'Cal',
    ]);
    // Each later page is asked for with the cursor the page before it gave.
    const sent = api.mock.calls.map(([, init]) => JSON.parse(String(init?.body)).cursor);
    expect(sent).toEqual([undefined, cursor(3), cursor(2)]);
  });
});
