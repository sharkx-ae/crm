import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { rawClient, type SeededProject, seedProject } from '../../../tests/helpers/db.ts';
import {
  asSession,
  buildTestApp,
  freshIp,
  type SeededUser,
  seedUser,
  signIn,
  signInSuperAdmin,
} from '../../../tests/helpers/http.ts';
import { type TicketDetail, type TicketsPage, ticketDetail } from '../../contracts/tickets.ts';
import { getPool } from '../../db/index.ts';
import { setEmailTransport } from '../../lib/email/index.ts';
import { getApiEnv } from '../../lib/env.ts';
import { stopQueue } from '../../lib/queue/index.ts';

// R19: who sees and marks a ticket, the audit trail, the bells and the queued emails.

let app: FastifyInstance;
let manager: SeededUser;
let disabled: SeededUser;
let client: SeededUser;
let mate: SeededUser;
let superId: string;
const token = { manager: '', super: '', client: '', mate: '' };
let a: SeededProject;
let b: SeededProject;
const db = rawClient();

const SECRET = 'zebra-quartz';

beforeAll(async () => {
  await db.connect();
  getApiEnv().TICKET_EMAILS_ENABLED = true; // paused by default; one test below covers that
  const built = await buildTestApp();
  app = built.app;
  manager = await seedUser({ role: 'manager' });
  disabled = await seedUser({ role: 'manager', status: 'disabled' });
  client = await seedUser({ role: 'client' });
  a = await seedProject(client.id, manager.id);
  b = await seedProject(client.id, manager.id); // the same client user is in A and B (R17)
  mate = await seedUser({ role: 'client', projectId: a.projectId });
  await db.query("update users set name = 'Rami Manager' where id = $1", [manager.id]);
  token.manager = (await signIn(app, built.mail, manager.email)).token;
  token.client = (await signIn(app, built.mail, client.email)).token;
  token.mate = (await signIn(app, built.mail, mate.email)).token;
  const sa = await signInSuperAdmin(app, built.mail);
  token.super = sa.token;
  superId = sa.id;
});
afterAll(async () => {
  // One email per seeded manager. The queue outlives this file, so leftovers would hold up later worker tests.
  await db.query(
    "delete from pgboss.job where name = 'email.send' and data->>'template' in ('ticket_new', 'ticket_resolved')",
  );
  await app.close();
  await stopQueue();
  await db.end();
  setEmailTransport(undefined);
  await getPool().end();
});

const call = (method: 'GET' | 'POST', url: string, as: string, payload?: object) =>
  app.inject({ method, url, headers: asSession(as, { 'x-client-ip': freshIp() }), payload });

const body = (over: Record<string, unknown> = {}) => ({
  projectId: a.projectId,
  clientRequestId: randomUUID(),
  subject: 'Leads stopped',
  message: `No leads since Monday ${SECRET}`,
  ...over,
});
async function raise(over: Record<string, unknown> = {}, as = token.client): Promise<TicketDetail> {
  // The hourly limit has its own test.
  await db.query("delete from rate_limits where key like 'ticket-create:%'");
  const res = await call('POST', '/tickets', as, body(over));
  expect(res.statusCode, res.body).toBe(200);
  return res.json() as TicketDetail;
}
const mark = (t: TicketDetail, status: string, as = token.manager) =>
  call('POST', `/tickets/${t.ticket.id}/status`, as, { projectId: t.ticket.projectId, status });
const read = async (as: string, query: string) => {
  const res = await call('GET', `/tickets?${query}`, as);
  expect(res.statusCode, res.body).toBe(200);
  return res.json() as TicketsPage;
};
const audits = async (id: string) =>
  (
    await db.query(
      'select action, actor_id, project_id, meta from audit_log where entity_id = $1 order by at',
      [id],
    )
  ).rows;
const bells = async (id: string) =>
  (
    await db.query<{ user_id: string; kind: string }>(
      'select user_id, kind from notifications where ref_id = $1',
      [id],
    )
  ).rows;
const emails = async (id: string) =>
  (
    await db.query<{ to: string; template: string; data: Record<string, unknown> }>(
      `select data->>'to' as "to", data->>'template' as template, data->'data' as data
       from pgboss.job where name = 'email.send' and data::text like $1`,
      [`%ticket=${id}%`],
    )
  ).rows;

describe('raising a ticket', () => {
  it('is open, seen by a colleague and by staff, with one audit row that has no text', async () => {
    const t = await raise();
    expect(t).toMatchObject({
      view: 'client',
      ticket: { status: 'open', subject: 'Leads stopped', statusChangedAt: null },
    });
    for (const as of [token.mate, token.manager, token.super]) {
      const page = await read(as, `projectId=${a.projectId}`);
      expect(page.rows[0]?.id).toBe(t.ticket.id);
    }
    const rows = await audits(t.ticket.id);
    expect(rows).toEqual([
      { action: 'ticket.created', actor_id: client.id, project_id: a.projectId, meta: {} },
    ]);
  });

  it('tells every active manager and the super admin once, by bell and email, without the text', async () => {
    const t = await raise();
    const told = await bells(t.ticket.id);
    const ids = told.map((r) => r.user_id);
    expect(told.every((r) => r.kind === 'ticket_new')).toBe(true);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual(expect.arrayContaining([manager.id, superId]));
    expect(ids).not.toContain(disabled.id);
    expect(ids).not.toContain(client.id);
    const mails = await emails(t.ticket.id);
    expect(mails).toHaveLength(ids.length);
    expect(mails.map((m) => m.to)).toContain(manager.email);
    expect(JSON.stringify(mails)).not.toContain(SECRET);
    expect(JSON.stringify(mails)).not.toContain('Leads stopped');
    expect(mails[0]?.data.link).toMatch(new RegExp(`/p/${a.projectId}/support\\?ticket=`));

    const bell = await call('GET', '/notifications', token.manager);
    expect(bell.json().items[0]).toMatchObject({ kind: 'ticket_new', title: 'New support ticket' });
  });

  it('the same request id twice, also at the same moment, makes one ticket and one set of alerts', async () => {
    const same = body();
    const [x, y] = await Promise.all([
      call('POST', '/tickets', token.client, same),
      call('POST', '/tickets', token.client, same),
    ]);
    const z = await call('POST', '/tickets', token.client, same);
    const ids = [x, y, z].map((r) => (r.json() as TicketDetail).ticket.id);
    expect(new Set(ids).size).toBe(1);
    const id = ids[0] as string;
    expect(await audits(id)).toHaveLength(1);
    const told = await bells(id);
    expect(new Set(told.map((r) => r.user_id)).size).toBe(told.length);
    expect(await emails(id)).toHaveLength(told.length);
  });

  it('staff cannot raise one; bad text is refused; control characters and extra spaces are removed', async () => {
    expect((await call('POST', '/tickets', token.manager, body())).statusCode).toBe(403);
    expect((await call('POST', '/tickets', token.super, body())).statusCode).toBe(403);
    for (const bad of [
      { subject: 'ab' },
      { subject: 'x'.repeat(121) },
      { subject: 'a\u0001\u0002' },
      { message: '  ' },
      { message: '\u0001' },
      { message: 'x'.repeat(4001) },
    ]) {
      const res = await call('POST', '/tickets', token.client, body(bad));
      expect(res.statusCode, JSON.stringify(bad).slice(0, 40)).toBe(422);
    }
    const t = await raise({ subject: 'Two\nlines\u0000 here', message: 'one\r\ntwo <b>x</b>' });
    expect(t.ticket.subject).toBe('Two lines here');
    expect(t.message).toBe('one\ntwo <b>x</b>');
  });

  it('the eleventh ticket in an hour is refused, and a repeat of an accepted one is not', async () => {
    await db.query("delete from rate_limits where key like 'ticket-create:%'");
    const firstBody = body();
    for (let i = 0; i < 10; i++) {
      const res = await call('POST', '/tickets', token.mate, i === 0 ? firstBody : body());
      expect(res.statusCode).toBe(200);
    }
    const over = await call('POST', '/tickets', token.mate, body());
    expect(over.statusCode).toBe(429);
    expect(over.json().error.retryAfterSec).toBeGreaterThan(0);
    expect((await call('POST', '/tickets', token.mate, firstBody)).statusCode).toBe(200);
  });
});

describe('a ticket that cannot be saved', () => {
  it('leaves no text in the error log, and does not use up the limit', async () => {
    await db.query("delete from rate_limits where key like 'ticket-create:%'");
    await db.query(`create function r19_refuse() returns trigger language plpgsql as
      $$ begin raise exception 'refused'; end $$`);
    await db.query(
      'create trigger r19_refuse before insert on support_tickets for each row execute function r19_refuse()',
    );
    const since = new Date();
    try {
      for (let i = 0; i < 11; i++) {
        expect((await call('POST', '/tickets', token.mate, body())).statusCode).toBe(500);
      }
    } finally {
      await db.query('drop trigger r19_refuse on support_tickets');
      await db.query('drop function r19_refuse()');
    }
    const logged = async () =>
      (
        await db.query<{ message: string; row: string }>(
          "select message, e::text as row from error_log e where fingerprint like 'api:%tickets%' and created_at >= $1",
          [since],
        )
      ).rows;
    await expect.poll(async () => (await logged()).length, { timeout: 5000 }).toBe(11);
    for (const r of await logged()) {
      expect(r.message).toContain('params: [cut]');
      expect(r.row).not.toContain(SECRET);
      expect(r.row).not.toContain('Leads stopped');
    }
    expect((await call('POST', '/tickets', token.mate, body())).statusCode).toBe(200);
  });

  it('the last ticket of the hour, sent five times at once, is saved and never refused', async () => {
    await db.query("delete from rate_limits where key like 'ticket-create:%'");
    for (let i = 0; i < 9; i++) await call('POST', '/tickets', token.mate, body());
    const last = body();
    const sent = await Promise.all(
      Array.from({ length: 5 }, () => call('POST', '/tickets', token.mate, last)),
    );
    expect(sent.map((r) => r.statusCode)).toEqual([200, 200, 200, 200, 200]);
    expect((await call('POST', '/tickets', token.mate, body())).statusCode).toBe(429);
  });
});

describe('a client user in two projects', () => {
  it('sees only the open project, and a ticket of B under A is 404', async () => {
    const inB = await raise({ projectId: b.projectId });
    const pageA = await read(token.client, `projectId=${a.projectId}&limit=100`);
    expect(pageA.rows.every((r) => r.projectId === a.projectId)).toBe(true);
    const url = (p: string) => `/tickets/${inB.ticket.id}?projectId=${p}`;
    expect((await call('GET', url(a.projectId), token.client)).statusCode).toBe(404);
    expect((await call('GET', url(b.projectId), token.client)).statusCode).toBe(200);
    expect((await call('GET', url(b.projectId), token.mate)).statusCode).toBe(404);
    // Staff too: the project in the request must be the ticket's.
    expect((await call('GET', url(a.projectId), token.manager)).statusCode).toBe(404);
  });
});

describe('marking a ticket', () => {
  it('moves between any two statuses, one audit row each, and the client never sees who did it', async () => {
    const t = await raise();
    const steps = ['resolved', 'open', 'in_progress', 'resolved', 'in_progress', 'open'];
    for (const s of steps) expect((await mark(t, s)).statusCode).toBe(200);
    const rows = (await audits(t.ticket.id)).filter((r) => r.action === 'ticket.status_changed');
    expect(rows.map((r) => r.meta)).toEqual(
      steps.map((to, i) => ({ from: i ? steps[i - 1] : 'open', to })),
    );
    const url = `/tickets/${t.ticket.id}?projectId=${a.projectId}`;
    const staff = (await call('GET', url, token.super)).json();
    expect(staff).toMatchObject({ view: 'staff', statusChangedByName: 'Rami Manager' });
    const own = await call('GET', url, token.client);
    expect(own.json()).toMatchObject({ view: 'client', ticket: { status: 'open' } });
    expect(own.json().ticket.statusChangedAt).not.toBeNull();
    expect(own.body).not.toContain('Rami Manager');
    expect(
      ticketDetail.safeParse({ ...(own.json() as TicketDetail), statusChangedByName: 'x' }).success,
    ).toBe(false);
  });

  it('two people marking at the same moment: each audit row starts where the one before ended', async () => {
    const t = await raise();
    const sent = await Promise.all([
      mark(t, 'resolved'),
      mark(t, 'in_progress', token.super),
      mark(t, 'resolved', token.super),
      mark(t, 'in_progress'),
    ]);
    expect(sent.map((r) => r.statusCode)).toEqual([200, 200, 200, 200]);
    const { rows } = await db.query<{ meta: { from: string; to: string } }>(
      "select meta from audit_log where entity_id = $1 and action = 'ticket.status_changed'",
      [t.ticket.id],
    );
    // Follow the chain from Open: every row is used once, and none keeps the status it had.
    const left = rows.map((r) => r.meta);
    expect(left.every((m) => m.from !== m.to)).toBe(true);
    const leaving = (s: string) => left.filter((m) => m.from === s).length;
    const arriving = (s: string) => left.filter((m) => m.to === s).length;
    expect(leaving('open')).toBe(1);
    const url = `/tickets/${t.ticket.id}?projectId=${a.projectId}`;
    const now = (await call('GET', url, token.manager)).json().ticket.status as string;
    for (const s of ['in_progress', 'resolved'])
      expect(arriving(s) - leaving(s), s).toBe(s === now ? 1 : 0);
  });

  it('a client user is refused', async () => {
    const t = await raise();
    expect((await mark(t, 'resolved', token.client)).statusCode).toBe(403);
  });

  it('the status it already has writes and sends nothing', async () => {
    const t = await raise();
    expect((await mark(t, 'open')).statusCode).toBe(200);
    expect(await audits(t.ticket.id)).toHaveLength(1);
    expect((await bells(t.ticket.id)).filter((r) => r.kind === 'ticket_status')).toEqual([]);
  });

  it('bells the person who raised it on every change, and emails only when resolved', async () => {
    const t = await raise();
    const own = async () =>
      (await bells(t.ticket.id)).filter((r) => r.kind === 'ticket_status').map((r) => r.user_id);
    const mails = async () =>
      (await emails(t.ticket.id)).filter((m) => m.template === 'ticket_resolved').map((m) => m.to);
    await mark(t, 'in_progress');
    expect(await own()).toEqual([client.id]);
    expect(await mails()).toEqual([]);
    await mark(t, 'resolved');
    expect(await own()).toEqual([client.id, client.id]);
    expect(await mails()).toEqual([client.email]);
    await mark(t, 'open');
    await mark(t, 'resolved');
    expect(await mails()).toEqual([client.email, client.email]);
    const bell = await call('GET', `/notifications?projectId=${a.projectId}`, token.client);
    expect(bell.json().items[0]).toMatchObject({
      kind: 'ticket_status',
      title: 'Your support ticket was updated',
    });
  });

  it('sends no email while ticket emails are paused; the bells still arrive', async () => {
    getApiEnv().TICKET_EMAILS_ENABLED = false;
    try {
      const t = await raise();
      expect((await mark(t, 'resolved')).statusCode).toBe(200);
      const kinds = (await bells(t.ticket.id)).map((r) => r.kind);
      expect(kinds).toEqual(expect.arrayContaining(['ticket_new', 'ticket_status']));
      expect(await emails(t.ticket.id)).toEqual([]);
    } finally {
      getApiEnv().TICKET_EMAILS_ENABLED = true;
    }
  });

  it('tells nobody when the person is disabled, removed or deleted; the ticket stays', async () => {
    const gone = await seedUser({ role: 'client', projectId: a.projectId });
    const other = await seedUser({ role: 'client', projectId: a.projectId });
    const ticketOf = async (user: SeededUser) => {
      const t = await raise();
      await db.query('update support_tickets set created_by = $1 where id = $2', [
        user.id,
        t.ticket.id,
      ]);
      return t;
    };
    const silent = async (t: TicketDetail) => {
      expect((await mark(t, 'resolved')).statusCode).toBe(200);
      expect((await bells(t.ticket.id)).filter((r) => r.kind === 'ticket_status')).toEqual([]);
      const mails = await emails(t.ticket.id);
      expect(mails.filter((m) => m.template === 'ticket_resolved')).toEqual([]);
    };
    const [t1, t2, t3] = [await ticketOf(gone), await ticketOf(other), await ticketOf(other)];
    await db.query('delete from project_members where user_id = $1', [gone.id]);
    await silent(t1);
    await db.query("update users set status = 'disabled' where id = $1", [other.id]);
    await silent(t2);
    await db.query('delete from users where id = $1', [other.id]);
    await silent(t3);
    const page = await read(token.manager, `projectId=${a.projectId}&limit=100`);
    expect(page.rows.find((r) => r.id === t3.ticket.id)?.createdByName).toBeNull();
  });
});

describe('the list', () => {
  it('staff see every project, filter by project and status, and the counts match the rows', async () => {
    const inB = await raise({ projectId: b.projectId });
    await mark(inB, 'resolved');
    const all = await read(token.manager, 'limit=100');
    expect(new Set(all.rows.map((r) => r.projectId)).size).toBeGreaterThan(1);
    for (const scope of [`projectId=${b.projectId}&`, '']) {
      const { counts } = await read(token.super, scope);
      for (const status of ['open', 'in_progress', 'resolved'] as const) {
        let seen = 0;
        for (let page = 1; ; page++) {
          const p = await read(token.super, `${scope}status=${status}&limit=100&page=${page}`);
          expect(p.total).toBe(counts[status]);
          expect(p.rows.every((r) => r.status === status)).toBe(true);
          seen += p.rows.length;
          if (p.rows.length < 100) break;
        }
        expect(seen).toBe(counts[status]);
      }
    }
  });

  it('pages newest first without a repeat', async () => {
    const one = await read(token.client, `projectId=${a.projectId}&limit=10&page=1`);
    const two = await read(token.client, `projectId=${a.projectId}&limit=10&page=2`);
    const rows = [...one.rows, ...two.rows];
    expect(new Set(rows.map((r) => r.id)).size).toBe(rows.length);
    const times = rows.map((r) => r.createdAt);
    expect([...times].sort().reverse()).toEqual(times);
  });
});
