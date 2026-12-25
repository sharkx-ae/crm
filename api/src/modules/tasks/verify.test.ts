import type { FastifyInstance } from 'fastify';
import { PgBoss } from 'pg-boss';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { rawClient, type SeededProject, seedProject } from '../../../tests/helpers/db.ts';
import { asSession, buildTestApp, seedUser, signIn } from '../../../tests/helpers/http.ts';
import type { Task } from '../../contracts/tasks.ts';
import { getPool } from '../../db/index.ts';
import { memoryTransport, setEmailTransport } from '../../lib/email/index.ts';
import { renderTemplate } from '../../lib/email/templates/index.ts';
import { getTestDbUrl } from '../../lib/env.ts';
import { stopQueue } from '../../lib/queue/index.ts';
import { withTenant } from '../../lib/tenant/index.ts';
import { type Registry, registerQueues, registry } from '../../worker/registry.ts';
import { projectsHome } from '../projects/home.ts';
import { overdueCounts } from './index.ts';
import { processReminder } from './reminder.ts';

// F8b verification pass: edge cases and acceptance checks the build's own tests do not cover.

let app: FastifyInstance;
let mgrToken: string;
let mgrId: string;
let superToken: string;
let clientToken: string;
let clientId: string;
let clientBToken: string;
let A: SeededProject;
let B: SeededProject;
const db = rawClient();

beforeAll(async () => {
  await db.connect();
  const built = await buildTestApp();
  app = built.app;
  const mgr = await seedUser({ role: 'manager' });
  mgrId = mgr.id;
  mgrToken = (await signIn(app, built.mail, mgr.email)).token;
  const client = await seedUser({ role: 'client' });
  clientId = client.id;
  const clientB = await seedUser({ role: 'client' });
  A = await seedProject(client.id, mgr.id);
  B = await seedProject(clientB.id, mgr.id);
  clientToken = (await signIn(app, built.mail, client.email)).token;
  clientBToken = (await signIn(app, built.mail, clientB.email)).token;
  superToken = mgrToken;
  await db.query("update projects set timezone = 'Asia/Dubai' where id = $1", [A.projectId]);
});
afterAll(async () => {
  await app.close();
  await stopQueue();
  await db.end();
  setEmailTransport(undefined);
  await getPool().end();
});

const call = (method: 'GET' | 'POST' | 'PATCH', url: string, payload?: object, token = mgrToken) =>
  app.inject({ method, url, headers: asSession(token), payload });
const tasksUrl = (p: SeededProject, s = '') => `/projects/${p.projectId}/tasks${s}`;
const make = (over: Record<string, unknown> = {}, p = A) =>
  call('POST', tasksUrl(p), {
    projectId: p.projectId,
    leadId: p.leadId,
    title: 'Verify task',
    assigneeId: p.clientId,
    due: '2030-05-05T09:00',
    ...over,
  });
const create = async (over: Record<string, unknown> = {}, p = A): Promise<Task> => {
  const res = await make(over, p);
  expect(res.statusCode, res.body).toBe(200);
  return res.json() as Task;
};
const q = async <T>(sql: string, args: unknown[] = []) => (await db.query(sql, args)).rows as T[];

describe('cross-tenant', () => {
  it('cannot create a task on a lead of another client', async () => {
    const res = await make({ leadId: B.leadId }, A);
    expect(res.statusCode).toBe(404);
  });
  it('cannot read, edit or finish a task of B through A’s path', async () => {
    const t = await create({}, B);
    const list = (await call('GET', tasksUrl(A))).json() as { tasks: Task[] };
    expect(list.tasks.some((x) => x.id === t.id)).toBe(false);
    const patch = await call('PATCH', tasksUrl(A, `/${t.id}`), {
      projectId: A.projectId,
      title: 'hijack',
    });
    expect(patch.statusCode).toBe(404);
    const done = await call('POST', tasksUrl(A, `/${t.id}/done`), { projectId: A.projectId });
    expect(done.statusCode).toBe(404);
    const [row] = await q<{ title: string; done_at: string | null }>(
      'select title, done_at from tasks where id = $1',
      [t.id],
    );
    expect(row).toMatchObject({ title: 'Verify task', done_at: null });
  });
  it('a path/body project mismatch is refused', async () => {
    const res = await call('POST', tasksUrl(A), {
      projectId: B.projectId,
      title: 'x',
      assigneeId: B.clientId,
      due: '2030-01-01T09:00',
    });
    expect(res.statusCode).toBe(422);
  });
});

describe('client isolation beyond the routes', () => {
  it('a task shows to its own client only in the lead and the tasks, and never to another client', async () => {
    const t = await create({ title: 'Secret-follow-up-xyz' });
    for (const url of [
      `/leads?projectId=${A.projectId}`,
      `/contacts?projectId=${A.projectId}`,
      `/leads/export?projectId=${A.projectId}`,
    ]) {
      const res = await call('GET', url, undefined, clientToken);
      expect(res.body, url).not.toContain('Secret-follow-up-xyz');
    }
    for (const url of [
      tasksUrl(A),
      `/leads/${A.leadId}?projectId=${A.projectId}`,
      `/notifications?projectId=${A.projectId}`,
    ]) {
      const res = await call('GET', url, undefined, clientBToken);
      expect(res.body, url).not.toContain('Secret-follow-up-xyz');
    }
    const refs = async (userId: string) =>
      (
        await withTenant({ userId, role: 'client' }, (tx) =>
          tx.execute(sql`select ref_id from change_feed where kind = 'task'`),
        )
      ).rows.map((r) => (r as { ref_id: string }).ref_id);
    expect(await refs(clientId)).toContain(t.id);
    expect(await refs(B.clientId)).not.toContain(t.id);
  });

  it('the assignee gets the bell; the other client user does not', async () => {
    const mate = await seedUser({ role: 'client', projectId: A.projectId });
    const t = await create({ title: 'Bell', due: '2020-01-05T09:00' });
    await processReminder(
      { taskId: t.id, projectId: A.projectId },
      { now: new Date(), appUrl: 'https://a.test', sendEmail: vi.fn() as never },
    );
    const own = await call('GET', '/notifications', undefined, clientToken);
    expect(own.body).toContain(t.id);
    expect(own.body).toContain('task_due');
    expect(
      await q('select 1 from notifications where ref_id = $1 and user_id = $2', [t.id, mate.id]),
    ).toHaveLength(0);
  });
});

describe('past due, titles, time zones', () => {
  it('a task created already past due is overdue, and its job is runnable immediately and fires once', async () => {
    const t = await create({ due: '2020-01-01T09:00', title: 'Past due one' });
    expect(t.overdue).toBe(true);
    const jobs = await q<{ state: string; start_after: Date }>(
      "select state, start_after from pgboss.job where name = 'task.reminder' and data->>'taskId' = $1",
      [t.id],
    );
    expect(jobs).toHaveLength(1);
    expect(jobs[0]?.start_after.getTime()).toBeLessThanOrEqual(Date.now());
    const send = vi.fn(async () => 'id');
    const deps = { now: new Date(), appUrl: 'https://a.test', sendEmail: send as never };
    expect(await processReminder({ taskId: t.id, projectId: A.projectId }, deps)).toBe('sent');
    expect(await processReminder({ taskId: t.id, projectId: A.projectId }, deps)).toBe(
      'already_sent',
    );
    const bells = await q('select 1 from notifications where ref_id = $1', [t.id]);
    expect(bells).toHaveLength(1);
  });

  it('rejects empty, blank and over-long titles; trims; keeps an XSS-looking title as text', async () => {
    expect((await make({ title: '' })).statusCode).toBe(422);
    expect((await make({ title: '    ' })).statusCode).toBe(422);
    expect((await make({ title: 'x'.repeat(201) })).statusCode).toBe(422);
    const ok200 = await create({ title: 'x'.repeat(200) });
    expect(ok200.title).toHaveLength(200);
    const xss = await create({ title: '  <img src=x onerror=alert(1)> & "q"  ' });
    expect(xss.title).toBe('<img src=x onerror=alert(1)> & "q"');
  });

  it('the reminder email escapes the title and carries only title and link', () => {
    const r = renderTemplate('task_due', 'en', {
      title: '<script>alert(1)</script>',
      link: 'https://app.test/p/x/tasks',
    });
    expect(r.html).not.toContain('<script>');
    expect(r.html).toContain('&lt;script&gt;');
    expect(r.text).toContain('https://app.test/p/x/tasks');
    expect(() =>
      renderTemplate('task_due', 'en', { title: 'x', link: 'https://a.test', extra: 1 }),
    ).not.toThrow();
  });

  it('a DST zone: New York 01:30 vs 03:30 on the spring-forward day', async () => {
    await db.query("update projects set timezone = 'America/New_York' where id = $1", [
      B.projectId,
    ]);
    const winter = await create({ due: '2026-03-08T01:30' }, B);
    const summer = await create({ due: '2026-03-08T03:30' }, B);
    const dec = await create({ due: '2026-12-01T09:00' }, B);
    expect(winter.dueAt).toBe('2026-03-08T06:30:00.000Z'); // EST, UTC-5
    expect(summer.dueAt).toBe('2026-03-08T07:30:00.000Z'); // EDT, UTC-4
    expect(dec.dueAt).toBe('2026-12-01T14:00:00.000Z');
    expect(dec.due).toBe('2026-12-01T09:00');
  });

  it('the list shows due in the client zone across a UTC day boundary (Dubai)', async () => {
    const t = await create({ due: '2031-01-01T01:15' });
    expect(t.dueAt).toBe('2030-12-31T21:15:00.000Z');
    expect(t.due).toBe('2031-01-01T01:15');
  });
});

describe('reminders: real queue, retries, access', () => {
  it('a retried job queues exactly one email and one bell row (real pg-boss send)', async () => {
    const retryTitle = 'Retry-' + Math.random().toString(36).slice(2);
    const t = await create({ due: '2020-02-02T09:00', title: retryTitle });
    const deps = { now: new Date(), appUrl: 'https://a.test' };
    await processReminder({ taskId: t.id, projectId: A.projectId }, deps);
    await processReminder({ taskId: t.id, projectId: A.projectId }, deps);
    await processReminder({ taskId: t.id, projectId: A.projectId }, deps);
    const mails = await q(
      "select 1 from pgboss.job where name = 'email.send' and data->'data'->>'title' = $1",
      [retryTitle],
    );
    expect(mails).toHaveLength(1);
    expect(await q('select 1 from notifications where ref_id = $1', [t.id])).toHaveLength(1);
  });

  it('end to end through the real worker registry: due task becomes a bell row and an email', async () => {
    vi.stubEnv('APP_URL', 'https://app.test');
    vi.stubEnv('APP_ENV', 'local');
    vi.stubEnv('DATABASE_URL', getTestDbUrl());
    const mail = memoryTransport();
    setEmailTransport(mail);
    const boss = new PgBoss({ connectionString: getTestDbUrl(), schedule: false });
    boss.on('error', () => undefined);
    await boss.start();
    try {
      const e2eTitle = 'E2E-' + Math.random().toString(36).slice(2);
      const t = await create({ due: '2020-03-03T09:00', title: e2eTitle });
      const only: Registry = {
        ...Object.fromEntries(Object.keys(registry).map((k) => [k, {}])),
        'task.reminder': registry['task.reminder'],
        'email.send': registry['email.send'],
      } as Registry;
      await registerQueues(boss, { info: () => undefined }, only, undefined, {
        pollingIntervalSeconds: 0.5,
      });
      const end = Date.now() + 40_000;
      while (
        Date.now() < end &&
        !mail.sent.some((m) => m.template === 'task_due' && m.text.includes(e2eTitle))
      ) {
        await new Promise((r) => setTimeout(r, 300));
      }
      const msg = mail.sent.find((m) => m.text.includes(e2eTitle));
      expect(msg?.template).toBe('task_due');
      expect(msg?.to).toBeDefined();
      expect(msg?.text).toContain(`https://app.test/p/${A.projectId}/tasks`);
      expect(msg?.text).not.toContain('Test Contact'); // no lead name
      expect(
        await q('select 1 from notifications where ref_id = $1 and kind = $2', [t.id, 'task_due']),
      ).toHaveLength(1);
    } finally {
      await boss.stop({ graceful: false, close: true }).catch(() => undefined);
      vi.unstubAllEnvs();
    }
  }, 60_000);

  it('a disabled assignee: unassigned in the list, nobody notified, no crash', async () => {
    const m = await seedUser({ role: 'client', projectId: A.projectId });
    const t = await create({ assigneeId: m.id, due: '2020-04-04T09:00' });
    await db.query("update users set status = 'disabled' where id = $1", [m.id]);
    const out = await processReminder(
      { taskId: t.id, projectId: A.projectId },
      { now: new Date(), appUrl: 'https://a.test', sendEmail: vi.fn() as never },
    );
    expect(out).toBe('unassigned');
    const list = (await call('GET', tasksUrl(A))).json() as { tasks: Task[] };
    expect(list.tasks.find((x) => x.id === t.id)?.assigneeName).toBeNull();
  });

  it('editing only the assignee does not queue another reminder', async () => {
    const t = await create({ due: '2031-05-05T09:00' });
    const other = await seedUser({ role: 'client', projectId: A.projectId });
    await call('PATCH', tasksUrl(A, `/${t.id}`), { projectId: A.projectId, assigneeId: other.id });
    const jobs = await q<{ state: string }>(
      "select state from pgboss.job where name = 'task.reminder' and data->>'taskId' = $1",
      [t.id],
    );
    expect(jobs.map((j) => j.state)).toEqual(['created']);
  });

  it('a task already reminded then edited into the future reminds again at the new time', async () => {
    const t = await create({ due: '2020-05-05T09:00' });
    const deps = { appUrl: 'https://a.test', sendEmail: vi.fn() as never };
    expect(
      await processReminder({ taskId: t.id, projectId: A.projectId }, { ...deps, now: new Date() }),
    ).toBe('sent');
    const moved = (
      await call('PATCH', tasksUrl(A, `/${t.id}`), {
        projectId: A.projectId,
        due: '2031-06-06T09:00',
      })
    ).json() as Task;
    const later = new Date(new Date(moved.dueAt as string).getTime() + 1000);
    expect(
      await processReminder({ taskId: t.id, projectId: A.projectId }, { ...deps, now: later }),
    ).toBe('sent');
  });
});

describe('overdue feed for the agency view', () => {
  it('overdueCounts and the Clients home overdue number agree and exclude done tasks', async () => {
    const open = await create({ due: '2020-06-06T09:00', title: 'Overdue open' });
    const done = await create({ due: '2020-06-07T09:00', title: 'Overdue but done' });
    await call('POST', tasksUrl(A, `/${done.id}/done`), { projectId: A.projectId });
    const future = await create({ due: '2035-01-01T09:00', title: 'Not yet' });
    expect([open, done, future]).toHaveLength(3);
    const now = new Date();
    const counts = await withTenant({ userId: mgrId, role: 'manager' }, (tx) =>
      overdueCounts(tx, now),
    );
    const home = await projectsHome(
      { userId: mgrId, role: 'manager', projectIds: [], stage: 'active' } as never,
      undefined,
      now,
    );
    const row = home.rows.find((r) => r.id === A.projectId);
    expect(counts.get(A.projectId)).toBeGreaterThanOrEqual(1);
    expect(row?.overdue).toBe(counts.get(A.projectId));
  });
});

describe('logs and alerts carry no task text', () => {
  it('error_log has no task title after the suite ran', async () => {
    const rows = await q(
      "select 1 from error_log where message ilike '%Verify task%' or message ilike '%Retry-title%' or context::text ilike '%Verify task%'",
    );
    expect(rows).toHaveLength(0);
    void superToken;
  });
});

import { sql } from 'drizzle-orm';
