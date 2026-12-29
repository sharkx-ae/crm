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

  it('M10 S1: marks a chat as a lead with a POST and no body fields, and reads leadId and created', async () => {
    const { api, calls } = setup(() => json({ leadId: ID, created: true }));
    await expect(api.markChatAsLead(PROJECT, ID)).resolves.toEqual({ leadId: ID, created: true });
    expect(calls[0]?.url).toContain(`/m/v1/projects/${PROJECT}/whatsapp/conversations/${ID}/lead`);
    expect(calls[0]?.init.method).toBe('POST');
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual({});
  });

  it('M24 S8: edits a lead with a PATCH of the changed fields, and reads the lead and changed', async () => {
    const lead = {
      id: ID,
      name: 'Layla M',
      phone: null,
      phoneDisplay: null,
      email: null,
      source: 'website',
      campaign: null,
      status: 'new',
      reason: null,
      createdAt: '2026-12-20T10:00:00.000Z',
      answers: {},
      ownerId: null,
      ownerName: null,
    };
    const { api, calls } = setup(() => json({ lead, changed: true }));
    const done = await api.updateLead(ID, { projectId: PROJECT, name: 'Layla M' });
    expect(done.changed).toBe(true);
    expect(done.lead.name).toBe('Layla M');
    expect(done.lead.services).toBeNull(); // the R18 defaults fill in for an older api
    expect(calls[0]?.url).toContain(`/m/v1/leads/${ID}`);
    expect(calls[0]?.init.method).toBe('PATCH');
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual({
      projectId: PROJECT,
      name: 'Layla M',
    });
  });

  it('M24 S8: deletes a lead with a DELETE that names the client project', async () => {
    const { api, calls } = setup(() => json({ ok: true }));
    await api.deleteLead(ID, PROJECT);
    expect(calls[0]?.url).toBe(`https://api.example.com/m/v1/leads/${ID}?projectId=${PROJECT}`);
    expect(calls[0]?.init.method).toBe('DELETE');
  });

  it('M11: lists tickets with the project only when given, reads one, raises one and marks one', async () => {
    const row = {
      id: ID,
      projectId: PROJECT,
      projectName: 'Client',
      subject: 'Leads not arriving',
      status: 'open',
      createdByName: null,
      createdAt: '2026-12-26T10:00:00.000Z',
      statusChangedAt: null,
    };
    const counts = { open: 1, in_progress: 0, resolved: 0 };
    let n = 0; // the first two calls are the lists, the rest answer with a ticket
    const { api, calls } = setup(() =>
      n++ < 2
        ? json({ rows: [row], total: 1, counts })
        : json({ view: 'client', ticket: row, message: 'm' }),
    );
    await api.tickets({ status: 'open' }); // staff: no projectId
    expect(calls[0]?.url).toContain('/m/v1/tickets?');
    expect(calls[0]?.url).toContain('status=open');
    expect(calls[0]?.url).not.toContain('projectId');
    await api.tickets({ projectId: PROJECT, page: 2 });
    expect(calls[1]?.url).toContain(`projectId=${PROJECT}`);
    expect(calls[1]?.url).toContain('page=2');
    await api.ticket(ID, PROJECT);
    expect(calls[2]?.url).toContain(`/m/v1/tickets/${ID}?projectId=${PROJECT}`);
    const body = {
      projectId: PROJECT,
      clientRequestId: ID,
      subject: 'Subject',
      message: 'Message',
    };
    await api.createTicket(body);
    expect(calls[3]?.init.method).toBe('POST');
    expect(JSON.parse(String(calls[3]?.init.body))).toEqual(body);
    await api.setTicketStatus(ID, { projectId: PROJECT, status: 'resolved' });
    expect(calls[4]?.url).toContain(`/m/v1/tickets/${ID}/status`);
    expect(JSON.parse(String(calls[4]?.init.body))).toEqual({
      projectId: PROJECT,
      status: 'resolved',
    });
  });
});

describe('reply with a file (M5 7c)', () => {
  it('sends the file as raw bytes with its own content type, the id and the caption in the query', async () => {
    const { api, calls } = setup(() =>
      json({ messageId: ID, status: 'pending', duplicate: false }),
    );
    const body = new Blob(['abc']);
    const res = await api.sendMedia(PROJECT, ID, { body, name: 'My photo.jpg' }, '  Hello  ', ID);
    expect(res.messageId).toBe(ID);
    const c = calls[0];
    expect(c?.url).toContain(`/m/v1/projects/${PROJECT}/whatsapp/conversations/${ID}/media?`);
    expect(c?.url).toContain(`clientRequestId=${ID}`);
    expect(c?.url).toContain('fileName=My%20photo.jpg');
    expect(c?.url).toContain('caption=Hello');
    expect(c?.init.method).toBe('POST');
    expect(c?.init.body).toBe(body);
    expect(headers(c)['content-type']).toBe('application/octet-stream');
    expect(headers(c).authorization).toBe('Bearer tok');
  });

  it('leaves the caption out when it is blank', async () => {
    const { api, calls } = setup(() =>
      json({ messageId: ID, status: 'pending', duplicate: false }),
    );
    await api.sendMedia(PROJECT, ID, { body: new Blob(['a']), name: 'a.pdf' }, '   ', ID);
    expect(calls[0]?.url).not.toContain('caption');
  });
});

// M23-46: the calls the dangerous actions make. Each must name the client project in its address and its body, and a
// disconnect of one number must carry that number's id and no other: otherwise the whole connector goes.
describe('the calls that change or remove something (M23-46)', () => {
  const failing = () => setup(() => json({}, 500));
  const body = (c?: { init: RequestInit }) => JSON.parse((c?.init.body as string) ?? 'null');

  it('disconnects one WhatsApp number with its id, and a connector without one', async () => {
    const one = failing();
    await one.api.disconnectIntegration(PROJECT, 'whatsapp', ID).catch(() => undefined);
    expect(one.calls[0]?.url).toBe(
      `https://api.example.com/m/v1/projects/${PROJECT}/integrations/whatsapp/disconnect`,
    );
    expect(one.calls[0]?.init.method).toBe('POST');
    expect(body(one.calls[0])).toEqual({ projectId: PROJECT, numberId: ID });

    const all = failing();
    await all.api.disconnectIntegration(PROJECT, 'meta').catch(() => undefined);
    expect(all.calls[0]?.url).toContain(`/projects/${PROJECT}/integrations/meta/disconnect`);
    expect(body(all.calls[0])).toEqual({ projectId: PROJECT }); // no numberId: not one number's call
  });

  it('deletes a number under its own client project, and finishes a task under its own too', async () => {
    const del = failing();
    await del.api.deleteWaNumber(PROJECT, ID).catch(() => undefined);
    expect(del.calls[0]?.url).toBe(
      `https://api.example.com/m/v1/projects/${PROJECT}/whatsapp/numbers/${ID}`,
    );
    expect(del.calls[0]?.init.method).toBe('DELETE');
    const task = failing();
    await task.api.completeTask(PROJECT, ID).catch(() => undefined);
    expect(task.calls[0]?.url).toBe(
      `https://api.example.com/m/v1/projects/${PROJECT}/tasks/${ID}/done`,
    );
    expect(body(task.calls[0])).toEqual({ projectId: PROJECT });
  });

  it('assigns a lead with the client project and the owner, and signs out with the bearer', async () => {
    const assign = failing();
    await assign.api.assignLead(ID, { projectId: PROJECT, ownerId: null }).catch(() => undefined);
    expect(assign.calls[0]?.url).toBe(`https://api.example.com/m/v1/leads/${ID}/assign`);
    expect(body(assign.calls[0])).toEqual({ projectId: PROJECT, ownerId: null });
    const out = failing();
    await out.api.logout().catch(() => undefined);
    expect(out.calls[0]?.url).toBe('https://api.example.com/m/v1/auth/logout');
    expect(headers(out.calls[0]).authorization).toBe('Bearer tok');
  });
});
