import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { rawClient, type SeededProject, seedProject } from '../../../tests/helpers/db.ts';
import { asSession, buildTestApp, seedUser, signIn } from '../../../tests/helpers/http.ts';
import type { Task } from '../../contracts/tasks.ts';
import { getPool } from '../../db/index.ts';
import { setEmailTransport } from '../../lib/email/index.ts';
import { stopQueue } from '../../lib/queue/index.ts';
import { processReminder } from './reminder.ts';

// F8b: the tasks routes, the audit trail, and the reminder job on a fake clock (`now` is passed in).

let app: FastifyInstance;
let managerToken: string;
let ownerId: string;
let mateId: string;
let clientToken: string;
let p: SeededProject;
const db = rawClient();

beforeAll(async () => {
  await db.connect();
  const built = await buildTestApp();
  app = built.app;
  const manager = await seedUser({ role: 'manager' });
  managerToken = (await signIn(app, built.mail, manager.email)).token;
  const client = await seedUser({ role: 'client' });
  p = await seedProject(client.id, manager.id);
  ownerId = client.id;
  mateId = (await seedUser({ role: 'client', projectId: p.projectId })).id;
  clientToken = (await signIn(app, built.mail, client.email)).token;
  await db.query("update projects set timezone = 'Asia/Dubai' where id = $1", [p.projectId]);
});
afterAll(async () => {
  await app.close();
  await stopQueue();
  await db.end();
  setEmailTransport(undefined);
  await getPool().end();
});

const url = (suffix = '') => `/projects/${p.projectId}/tasks${suffix}`;
const call = (
  method: 'GET' | 'POST' | 'PATCH',
  path: string,
  payload?: object,
  token = managerToken,
) => app.inject({ method, url: path, headers: asSession(token), payload });

async function create(over: Record<string, unknown> = {}): Promise<Task> {
  const res = await call('POST', url(), {
    projectId: p.projectId,
    leadId: p.leadId,
    title: 'Call back',
    assigneeId: ownerId,
    due: '2030-01-01T09:30',
    ...over,
  });
  expect(res.statusCode, res.body).toBe(200);
  return res.json() as Task;
}
const rows = async <T>(sql: string, args: unknown[]) => (await db.query(sql, args)).rows as T[];
const jobStates = async (taskId: string) =>
  (
    await rows<{ state: string }>(
      "select state from pgboss.job where name = 'task.reminder' and data->>'taskId' = $1",
      [taskId],
    )
  )
    .map((r) => r.state)
    .sort();
const auditCount = async (taskId: string, action: string) =>
  Number(
    (
      await rows<{ n: string }>(
        'select count(*) n from audit_log where entity_id = $1 and action = $2',
        [taskId, action],
      )
    )[0]?.n,
  );
const bells = async (taskId: string, userId: string) =>
  Number(
    (
      await rows<{ n: string }>(
        "select count(*) n from notifications where ref_id = $1 and user_id = $2 and kind = 'task_due'",
        [taskId, userId],
      )
    )[0]?.n,
  );

describe('tasks API', () => {
  it('creates a task from a lead: due time is read in the client zone, one audit row, one queued reminder', async () => {
    const t = await create({ due: '2030-01-01T09:30' });
    expect(t).toMatchObject({
      leadId: p.leadId,
      leadName: 'Test Contact',
      assigneeId: ownerId,
      due: '2030-01-01T09:30',
      dueAt: '2030-01-01T05:30:00.000Z', // Asia/Dubai is UTC+4
      doneAt: null,
      overdue: false,
    });
    expect(await auditCount(t.id, 'task.created')).toBe(1);
    expect(await jobStates(t.id)).toEqual(['created']);
  });

  it('lists the client tasks (open by default) with owner and due date, and the assignee choices', async () => {
    const t = await create({ title: 'Listed' });
    const res = await call('GET', url());
    expect(res.statusCode).toBe(200);
    const body = res.json() as { tasks: Task[]; assignees: { id: string }[]; timezone: string };
    expect(body.timezone).toBe('Asia/Dubai');
    expect(body.tasks.find((x) => x.id === t.id)).toMatchObject({ assigneeName: 'Test User' });
    expect(body.assignees.map((a) => a.id).sort()).toEqual([ownerId, mateId].sort());
  });

  it('a task just created is on top of the list, even when its due date is the latest (and in the lead drawer)', async () => {
    const early = await create({ title: 'Earlier, due soon', due: '2030-01-01T09:30' });
    const late = await create({ title: 'Newest, due last', due: '2031-06-01T09:30' });
    const open = (await call('GET', url())).json() as { tasks: Task[] };
    const ids = open.tasks.map((x) => x.id);
    expect(ids.indexOf(late.id)).toBe(0);
    expect(ids.indexOf(late.id)).toBeLessThan(ids.indexOf(early.id));
    const detail = (await call('GET', `/leads/${p.leadId}?projectId=${p.projectId}`)).json() as {
      tasks: Task[];
    };
    const open1 = detail.tasks.filter((x) => !x.doneAt);
    expect(open1[0]?.id).toBe(late.id);
  });

  it('can create without a lead (from the Tasks list)', async () => {
    const t = await create({ leadId: undefined, title: 'No lead' });
    expect(t.leadId).toBeNull();
  });

  it('marks done: one audit row, the reminder is cancelled, done twice changes nothing', async () => {
    const t = await create();
    const done = await call('POST', url(`/${t.id}/done`), { projectId: p.projectId });
    expect(done.statusCode).toBe(200);
    expect((done.json() as Task).doneAt).not.toBeNull();
    expect(await jobStates(t.id)).toEqual(['cancelled']);
    const again = await call('POST', url(`/${t.id}/done`), { projectId: p.projectId });
    expect((again.json() as Task).doneAt).toBe((done.json() as Task).doneAt);
    expect(await auditCount(t.id, 'task.completed')).toBe(2); // one row per request, the second says changed: false
    const open = (await call('GET', url())).json() as { tasks: Task[] };
    expect(open.tasks.some((x) => x.id === t.id)).toBe(false);
    const doneList = (await call('GET', url('?status=done'))).json() as { tasks: Task[] };
    expect(doneList.tasks.some((x) => x.id === t.id)).toBe(true);
  });

  it('editing the due date cancels the old reminder and queues a new one', async () => {
    const t = await create({ due: '2030-02-01T10:00' });
    const res = await call('PATCH', url(`/${t.id}`), {
      projectId: p.projectId,
      due: '2030-02-02T10:00',
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      due: '2030-02-02T10:00',
      dueAt: '2030-02-02T06:00:00.000Z',
    });
    expect(await jobStates(t.id)).toEqual(['cancelled', 'created']);
    expect(await auditCount(t.id, 'task.updated')).toBe(1);
  });

  it('refuses an assignee who is not an active user of this client (R16), and edits to a done task', async () => {
    const bad = await call('POST', url(), {
      projectId: p.projectId,
      title: 'x',
      assigneeId: (await seedUser({ role: 'manager' })).id,
      due: '2030-01-01T09:30',
    });
    expect(bad.statusCode).toBe(422);
    const disabled = await seedUser({
      role: 'client',
      status: 'disabled',
      projectId: p.projectId,
    });
    const bad2 = await call('POST', url(), {
      projectId: p.projectId,
      title: 'x',
      assigneeId: disabled.id,
      due: '2030-01-01T09:30',
    });
    expect(bad2.statusCode).toBe(422);
    const t = await create();
    await call('POST', url(`/${t.id}/done`), { projectId: p.projectId });
    const edit = await call('PATCH', url(`/${t.id}`), { projectId: p.projectId, title: 'late' });
    expect(edit.statusCode).toBe(409);
  });

  it('shows an assignee who lost access as unassigned', async () => {
    const m = await seedUser({ role: 'client', projectId: p.projectId });
    const t = await create({ assigneeId: m.id });
    expect(t.assigneeId).toBe(m.id);
    await db.query("update users set status = 'disabled' where id = $1", [m.id]);
    const body = (await call('GET', url())).json() as { tasks: Task[] };
    expect(body.tasks.find((x) => x.id === t.id)).toMatchObject({
      assigneeId: null,
      assigneeName: null,
    });
  });

  it('the lead drawer carries the lead tasks for staff', async () => {
    const t = await create({ title: 'Drawer task' });
    const res = await call('GET', `/leads/${p.leadId}?projectId=${p.projectId}`);
    expect(res.statusCode, res.body).toBe(200);
    const detail = res.json() as { view: string; tasks: Task[]; assignees: unknown[] };
    expect(detail.view).toBe('staff');
    expect(detail.tasks.some((x) => x.id === t.id)).toBe(true);
    expect(detail.assignees.length).toBeGreaterThan(0);
  });

  it('a client user works with the tasks of its own client: list, create, edit, finish, lead drawer (R16)', async () => {
    const t = await create({ title: 'Shared' });
    const list = await call('GET', url(), undefined, clientToken);
    expect(list.statusCode, list.body).toBe(200);
    expect((list.json() as { tasks: Task[] }).tasks.find((x) => x.id === t.id)).toMatchObject({
      assigneeName: 'Test User',
    });
    const made = await call(
      'POST',
      url(),
      {
        projectId: p.projectId,
        leadId: p.leadId,
        title: 'By the client',
        assigneeId: mateId,
        due: '2030-01-01T09:30',
      },
      clientToken,
    );
    expect(made.statusCode, made.body).toBe(200);
    const task = made.json() as Task;
    expect(task.assigneeId).toBe(mateId);
    const moved = await call(
      'PATCH',
      url(`/${task.id}`),
      { projectId: p.projectId, assigneeId: null },
      clientToken,
    );
    expect(moved.json()).toMatchObject({ assigneeId: null });
    const done = await call(
      'POST',
      url(`/${task.id}/done`),
      { projectId: p.projectId },
      clientToken,
    );
    expect(done.statusCode).toBe(200);
    const who = await rows<{ actor_kind: string; actor_id: string }>(
      'select actor_kind, actor_id from audit_log where entity_id = $1',
      [task.id],
    );
    expect(who).toHaveLength(3);
    for (const a of who) expect(a).toEqual({ actor_kind: 'client', actor_id: ownerId });
    const detail = await call(
      'GET',
      `/leads/${p.leadId}?projectId=${p.projectId}`,
      undefined,
      clientToken,
    );
    expect(detail.json().view).toBe('client');
    expect((detail.json().tasks as Task[]).some((x) => x.id === t.id)).toBe(true);
  });

  it('nobody named: the only client user gets it; with several it is unassigned; null is always nobody', async () => {
    const solo = await seedUser({ role: 'client' });
    const one = await seedProject(solo.id, ownerId);
    const post = (projectId: string, over: object = {}) =>
      call('POST', `/projects/${projectId}/tasks`, {
        projectId,
        title: 'Auto',
        due: '2030-01-01T09:30',
        ...over,
      });
    expect((await post(one.projectId)).json()).toMatchObject({ assigneeId: solo.id });
    expect((await post(one.projectId, { assigneeId: null })).json()).toMatchObject({
      assigneeId: null,
    });
    expect((await post(p.projectId)).json()).toMatchObject({ assigneeId: null });
  });
});

describe('task.reminder job (fake clock)', () => {
  const instant = (iso: string) => new Date(iso);
  const mail = () => vi.fn(async () => 'job-id');

  /** A task due in the past (real clock) so the bell row's real created_at is after it; `now` is what the job sees. */
  async function dueTask(dueLocal: string, assigneeId = ownerId): Promise<Task> {
    return create({ due: dueLocal, assigneeId });
  }

  it('fires once at the due time: one bell row, one email queued with only title and link', async () => {
    const t = await dueTask('2020-06-01T09:00');
    const send = mail();
    const due = instant(t.dueAt as string);
    const out = await processReminder(
      { taskId: t.id, projectId: p.projectId },
      { now: due, appUrl: 'https://app.test', sendEmail: send as never },
    );
    expect(out).toBe('sent');
    expect(await bells(t.id, ownerId)).toBe(1);
    expect(send).toHaveBeenCalledTimes(1);
    const [name, payload] = send.mock.calls[0] as unknown as [string, Record<string, unknown>];
    expect(name).toBe('email.send');
    expect(payload).toMatchObject({
      template: 'task_due',
      data: { title: 'Call back', link: expect.stringContaining('https://app.test') },
    });
    expect(Object.keys(payload.data as object).sort()).toEqual(['link', 'title']);
  });

  it('a retried job does not write a second bell row (and reuses the same email key)', async () => {
    const t = await dueTask('2020-06-02T09:00');
    const send = mail();
    const deps = {
      now: instant(t.dueAt as string),
      appUrl: 'https://app.test',
      sendEmail: send as never,
    };
    expect(await processReminder({ taskId: t.id, projectId: p.projectId }, deps)).toBe('sent');
    expect(await processReminder({ taskId: t.id, projectId: p.projectId }, deps)).toBe(
      'already_sent',
    );
    expect(await bells(t.id, ownerId)).toBe(1);
    const keys = send.mock.calls.map(
      (c) => (c as unknown as [string, unknown, { singletonKey: string }])[2].singletonKey,
    );
    expect(new Set(keys).size).toBe(1);
  });

  it('does nothing one millisecond before the due time', async () => {
    const t = await dueTask('2020-06-03T09:00');
    const send = mail();
    const early = new Date(Date.parse(t.dueAt as string) - 1);
    const out = await processReminder(
      { taskId: t.id, projectId: p.projectId },
      { now: early, appUrl: 'https://app.test', sendEmail: send as never },
    );
    expect(out).toBe('not_due');
    expect(await bells(t.id, ownerId)).toBe(0);
    expect(send).not.toHaveBeenCalled();
  });

  it('time-zone boundary: 00:30 in Dubai is 20:30 UTC the evening before', async () => {
    const t = await dueTask('2020-12-01T00:30');
    expect(t.dueAt).toBe('2020-11-30T20:30:00.000Z');
    const send = mail();
    const deps = { appUrl: 'https://app.test', sendEmail: send as never };
    const before = await processReminder(
      { taskId: t.id, projectId: p.projectId },
      { ...deps, now: instant('2020-11-30T20:29:59.000Z') },
    );
    expect(before).toBe('not_due');
    const at = await processReminder(
      { taskId: t.id, projectId: p.projectId },
      { ...deps, now: instant('2020-11-30T20:30:00.000Z') },
    );
    expect(at).toBe('sent');
  });

  it('done before due sends nothing, even if the job still runs', async () => {
    const t = await dueTask('2020-06-04T09:00');
    await call('POST', url(`/${t.id}/done`), { projectId: p.projectId });
    const send = mail();
    const out = await processReminder(
      { taskId: t.id, projectId: p.projectId },
      {
        now: instant('2020-06-04T05:00:00.000Z'),
        appUrl: 'https://app.test',
        sendEmail: send as never,
      },
    );
    expect(out).toBe('done');
    expect(await bells(t.id, ownerId)).toBe(0);
    expect(send).not.toHaveBeenCalled();
  });

  it('a reschedule makes the old job a no-op and the new one fires at the new time', async () => {
    const t = await dueTask('2020-06-05T09:00');
    const res = await call('PATCH', url(`/${t.id}`), {
      projectId: p.projectId,
      due: '2020-06-06T09:00',
    });
    const moved = res.json() as Task;
    const send = mail();
    const deps = { appUrl: 'https://app.test', sendEmail: send as never };
    // the old job wakes at the old time: the task is not due yet
    const old = await processReminder(
      { taskId: t.id, projectId: p.projectId },
      { ...deps, now: instant(t.dueAt as string) },
    );
    expect(old).toBe('not_due');
    const fresh = await processReminder(
      { taskId: t.id, projectId: p.projectId },
      { ...deps, now: instant(moved.dueAt as string) },
    );
    expect(fresh).toBe('sent');
    expect(await bells(t.id, ownerId)).toBe(1);
  });

  it('sends nothing when the assignee has lost access', async () => {
    const m = await seedUser({ role: 'client', projectId: p.projectId });
    const t = await dueTask('2020-06-07T09:00', m.id);
    await db.query("update users set status = 'disabled' where id = $1", [m.id]);
    const send = mail();
    const out = await processReminder(
      { taskId: t.id, projectId: p.projectId },
      { now: instant(t.dueAt as string), appUrl: 'https://app.test', sendEmail: send as never },
    );
    expect(out).toBe('unassigned');
    expect(await bells(t.id, m.id)).toBe(0);
    expect(send).not.toHaveBeenCalled();
  });

  it('reminds the assignee, not the other client user', async () => {
    const t = await dueTask('2020-06-08T09:00');
    await processReminder(
      { taskId: t.id, projectId: p.projectId },
      { now: instant(t.dueAt as string), appUrl: 'https://app.test', sendEmail: mail() as never },
    );
    expect(await bells(t.id, mateId)).toBe(0);
  });
});
