import { describe, expect, it, vi } from 'vitest';
import { createApiClient } from './client.ts';
import { createEndpoints, queryString } from './endpoints.ts';

const ID = '00000000-0000-4000-8000-000000000001';
const PROJECT = '00000000-0000-4000-8000-000000000002';
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

function setup(response: () => Response, token: string | null = 'tok') {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init as RequestInit });
    return response();
  });
  const api = createEndpoints(
    createApiClient({
      baseUrl: 'https://api.example.com',
      getToken: () => token,
      fetch: fetchMock as unknown as typeof fetch,
      requestId: () => 'req-1',
    }),
  );
  return { api, calls };
}
const headers = (c?: { init: RequestInit }) => (c?.init.headers ?? {}) as Record<string, string>;

const counts = { all: 0, unreviewed: 0, mql: 0, sql: 0, not_qualified: 0 };
// R16: the client page also carries the owner choices.
const clientPage = { view: 'client', counts, total: 0, sources: [], rows: [], owners: [] };
// A client row as the api sends it since R16: the allowlist plus the owner (never the stage, notes or events).
const clientRow = {
  id: ID,
  name: 'Layla',
  phone: null,
  phoneDisplay: null,
  email: null,
  source: 'meta',
  campaign: null,
  status: 'new',
  reason: null,
  createdAt: '2026-12-14T10:00:00.000Z',
  answers: {},
  ownerId: null,
  ownerName: null,
};

describe('queryString', () => {
  it('keeps defined values, drops empty ones, and encodes', () => {
    expect(queryString({ a: 1, b: undefined, c: '', d: 'x y&z' })).toBe('?a=1&d=x%20y%26z');
    expect(queryString({})).toBe('');
  });
});

describe('sign-in calls', () => {
  it('login carries no token (there is none yet) and the trusted-device header when the phone has one', async () => {
    const { api, calls } = setup(
      () =>
        json({
          stage: 'pending_2fa',
          sessionToken: 'x'.repeat(43),
          expiresAt: '2026-12-14T10:00:00.000Z',
          maskedEmail: 'a•••@x.com',
        }),
      'old-token',
    );
    await api.login({ email: 'a@x.com', password: 'p' }, 'D'.repeat(43));
    expect(calls[0]?.url).toBe('https://api.example.com/m/v1/auth/login');
    expect(headers(calls[0]).authorization).toBeUndefined();
    expect(headers(calls[0])['x-device-token']).toBe('D'.repeat(43));
    expect(JSON.parse(calls[0]?.init.body as string)).toEqual({ email: 'a@x.com', password: 'p' });
  });

  it('login without a device sends no device header', async () => {
    const { api, calls } = setup(() =>
      json({
        stage: 'pending_2fa',
        sessionToken: 'x'.repeat(43),
        expiresAt: '2026-12-14T10:00:00.000Z',
        maskedEmail: 'm',
      }),
    );
    await api.login({ email: 'a@x.com', password: 'p' });
    expect(headers(calls[0])['x-device-token']).toBeUndefined();
  });

  it('code verify and resend use the bearer (the pending token)', async () => {
    const { api, calls } = setup(() =>
      json({ maskedEmail: 'm', expiresAt: '2026-12-14T10:00:00.000Z' }),
    );
    await api.resendCode();
    expect(calls[0]?.url).toBe('https://api.example.com/m/v1/auth/code/send');
    expect(headers(calls[0]).authorization).toBe('Bearer tok');
  });
});

describe('lead calls', () => {
  it('lists with the project, 20 per page by default, and only the filters that are set', async () => {
    const { api, calls } = setup(() => json(clientPage));
    await api.leads({ projectId: PROJECT, tab: 'mql', q: 'layla', source: undefined, page: 2 });
    const url = new URL(calls[0]?.url ?? '');
    expect(url.pathname).toBe('/m/v1/leads');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      projectId: PROJECT,
      tab: 'mql',
      q: 'layla',
      page: '2',
      limit: '20',
    });
  });

  it('refuses a list that does not match the contract (a leaked field would be a contract error)', async () => {
    const leaky = { ...clientPage, rows: [{ ...clientRow, stage: 'won' }] };
    const { api } = setup(() => json(leaky));
    await expect(api.leads({ projectId: PROJECT })).rejects.toMatchObject({ kind: 'contract' });
  });

  it('accepts a client row with its owner (R16, M10 S7)', async () => {
    const page = { ...clientPage, rows: [{ ...clientRow, ownerId: ID, ownerName: 'Omar' }] };
    const { api } = setup(() => json(page));
    const res = await api.leads({ projectId: PROJECT });
    expect(res.view === 'client' && res.rows[0]?.ownerName).toBe('Omar');
  });

  it('marks a lead with the reason, as a POST to the lead', async () => {
    const { api, calls } = setup(() => json({}, 500));
    await api
      .markLead(ID, { projectId: PROJECT, to: 'not_qualified', reason: 'No answer' })
      .catch(() => undefined);
    expect(calls[0]?.url).toBe(`https://api.example.com/m/v1/leads/${ID}/status`);
    expect(calls[0]?.init.method).toBe('POST');
    expect(JSON.parse(calls[0]?.init.body as string)).toEqual({
      projectId: PROJECT,
      to: 'not_qualified',
      reason: 'No answer',
    });
  });

  it('reads a lead and its notes scoped to the client project', async () => {
    const { api, calls } = setup(() => json({}, 404));
    await api.lead(ID, PROJECT).catch(() => undefined);
    await api.notes(ID, PROJECT).catch(() => undefined);
    expect(calls[0]?.url).toBe(`https://api.example.com/m/v1/leads/${ID}?projectId=${PROJECT}`);
    expect(calls[1]?.url).toBe(
      `https://api.example.com/m/v1/leads/${ID}/notes?projectId=${PROJECT}`,
    );
  });
});

describe('inbox calls (R9, R7, R15)', () => {
  it('asks for a tab, stars a chat with the flag in the body, and reads a stored file', async () => {
    const { api, calls } = setup(() => json({ chats: [], nextCursor: null }));
    await api.inboxChats(PROJECT, { tab: 'starred' });
    expect(calls[0]?.url).toContain('/m/v1/projects/');
    expect(calls[0]?.url).toContain('tab=starred');

    const star = setup(() => json({ starred: true }));
    await expect(star.api.starChat(PROJECT, ID, true)).resolves.toEqual({ starred: true });
    expect(star.calls[0]?.url).toContain(`/inbox/chats/${ID}/star`);
    expect(star.calls[0]?.init.method).toBe('POST');
    expect(JSON.parse(String(star.calls[0]?.init.body))).toEqual({ starred: true });

    const media = setup(() => json({ mediaType: 'image/png', bytes: 'AAA=' }));
    await expect(media.api.messageMedia(PROJECT, ID)).resolves.toMatchObject({
      mediaType: 'image/png',
    });
    expect(media.calls[0]?.url).toContain(`/whatsapp/messages/${ID}/media`);
  });
});
