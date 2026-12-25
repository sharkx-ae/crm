import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { rawClient } from '../../../tests/helpers/db.ts';
import { seedUser } from '../../../tests/helpers/http.ts';
import { getPool } from '../../db/index.ts';
import { withSystem } from '../../lib/tenant/index.ts';
import { contacts } from '../contacts/schema.ts';
import { leadEvents, leads } from '../leads/schema.ts';
import { notifications } from '../notifications/schema.ts';
import { pipelineStages } from '../pipeline/schema.ts';
import { projects } from '../projects/schema.ts';
import { tasks } from '../tasks/schema.ts';
import { localToUtc } from '../tasks/time.ts';
import { type RuleEvent, runRules } from './engine.ts';
import { automationRules } from './schema.ts';

// Real actions, not a stub. Each case is its own client so an extra new-lead rule cannot also fire.
// The clock is a Date we pass in. Every client here has one active user unless a case says otherwise (R16).

const db = rawClient();
let phoneSeq = 0;

beforeAll(() => db.connect());

afterAll(async () => {
  await db.end();
  await getPool().end();
});

const phone = () => `+97156${String(++phoneSeq).padStart(7, '0')}`;
const openNow = () => localToUtc('2026-12-04T17:50', 'Asia/Dubai');
const closedNow = () => localToUtc('2026-12-04T19:00', 'Asia/Dubai');
const mondayOpen = () => localToUtc('2026-12-07T09:00', 'Asia/Dubai');

type Trigger = 'new_lead' | 'no_reply' | 'status_changed';
type ActionKind = 'assign' | 'notify' | 'create_task' | 'move_stage';

async function projectWith(userCount = 1) {
  const projectId = randomUUID();
  const stageA = randomUUID();
  const stageB = randomUUID();
  await withSystem(projectId, async (tx) => {
    await tx.insert(projects).values({
      id: projectId,
      name: `Actions ${projectId.slice(0, 8)}`,
    });
    await tx.insert(pipelineStages).values([
      { id: stageA, projectId, name: 'New', position: 0 },
      { id: stageB, projectId, name: 'Won', position: 1 },
    ]);
  });
  const users: string[] = [];
  for (let i = 0; i < userCount; i++)
    users.push((await seedUser({ role: 'client', projectId })).id);
  return { projectId, stageA, stageB, owner: users[0] as string };
}

async function makeLead(projectId: string, stageId: string, ownerId: string | null) {
  return withSystem(projectId, async (tx) => {
    const [contact] = await tx
      .insert(contacts)
      .values({ projectId, phoneE164: phone() })
      .returning({ id: contacts.id });
    if (!contact) throw new Error('contact');
    const [lead] = await tx
      .insert(leads)
      .values({
        projectId,
        contactId: contact.id,
        source: 'meta',
        stageId,
        ownerId,
      })
      .returning({ id: leads.id });
    if (!lead) throw new Error('lead');
    return lead.id;
  });
}

function conditions(trigger: Trigger): Record<string, unknown> {
  if (trigger === 'new_lead') return { sources: ['meta'] };
  if (trigger === 'no_reply') return { minutes: 15 };
  return { status: 'mql' };
}

function actionOf(kind: ActionKind, stageId: string): Record<string, unknown> {
  if (kind === 'create_task') return { kind, title: 'Call back' };
  if (kind === 'move_stage') return { kind, stageId };
  return { kind };
}

function eventFor(
  trigger: Trigger,
  projectId: string,
  leadId: string,
  ruleId: string,
  now: Date,
): RuleEvent {
  if (trigger === 'new_lead') return { projectId, leadId, kind: 'new_lead', source: 'meta', now };
  if (trigger === 'no_reply') return { projectId, leadId, kind: 'no_reply', ruleId, now };
  return { projectId, leadId, kind: 'status_changed', status: 'mql', now };
}

async function leadOf(projectId: string, leadId: string) {
  const [row] = await withSystem(projectId, (tx) =>
    tx
      .select({ ownerId: leads.ownerId, stageId: leads.stageId })
      .from(leads)
      .where(eq(leads.id, leadId)),
  );
  return row;
}

async function runCount(projectId: string, ruleId: string) {
  const [row] = await withSystem(projectId, (tx) =>
    tx
      .select({ runCount: automationRules.runCount })
      .from(automationRules)
      .where(eq(automationRules.id, ruleId)),
  );
  return row?.runCount;
}

const triggers = ['new_lead', 'no_reply', 'status_changed'] as const;
const kinds = ['assign', 'notify', 'create_task', 'move_stage'] as const;

describe.each(triggers)('%s', (trigger) => {
  it.each(kinds)('%s', async (kind) => {
    const { projectId, stageA, stageB, owner } = await projectWith();
    const leadId = await makeLead(projectId, stageA, kind === 'assign' ? null : owner);
    const ruleId = randomUUID();
    await withSystem(projectId, (tx) =>
      tx.insert(automationRules).values({
        id: ruleId,
        projectId,
        trigger,
        conditions: conditions(trigger),
        actions: [actionOf(kind, stageB)],
      }),
    );
    const now = openNow();
    const ran = await runRules(eventFor(trigger, projectId, leadId, ruleId, now));
    expect(ran).toEqual([ruleId]);
    expect(await runCount(projectId, ruleId)).toBe(1);

    const lead = await leadOf(projectId, leadId);
    if (kind === 'assign') {
      expect(lead?.ownerId).toBe(owner);
      return;
    }

    expect(lead?.ownerId).toBe(owner);

    if (kind === 'notify') {
      const rows = await withSystem(projectId, (tx) =>
        tx
          .select({ userId: notifications.userId, kind: notifications.kind })
          .from(notifications)
          .where(and(eq(notifications.projectId, projectId), eq(notifications.refId, leadId))),
      );
      expect(rows).toEqual([{ userId: owner, kind: 'rule' }]);
      return;
    }

    if (kind === 'create_task') {
      const rows = await withSystem(projectId, (tx) =>
        tx
          .select({
            id: tasks.id,
            assigneeId: tasks.assigneeId,
            title: tasks.title,
            dueAt: tasks.dueAt,
          })
          .from(tasks)
          .where(eq(tasks.leadId, leadId)),
      );
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ assigneeId: owner, title: 'Call back' });
      expect(rows[0]?.dueAt?.toISOString()).toBe(now.toISOString());
      const jobs = await db.query(
        "select state from pgboss.job where name = 'task.reminder' and data->>'taskId' = $1",
        [rows[0]?.id],
      );
      expect(jobs.rows.length).toBe(1);
      return;
    }

    expect(lead?.stageId).toBe(stageB);
    const events = await withSystem(projectId, (tx) =>
      tx
        .select({ kind: leadEvents.kind, actorKind: leadEvents.actorKind })
        .from(leadEvents)
        .where(and(eq(leadEvents.leadId, leadId), eq(leadEvents.kind, 'stage_changed'))),
    );
    expect(events).toEqual([{ kind: 'stage_changed', actorKind: 'system' }]);
  });
});

describe('rule actions and who owns the lead (R16)', () => {
  const run = async (
    userCount: number,
    action: Record<string, unknown>,
    ownerOf: (owner: string) => string | null | Promise<string>,
    now = openNow(),
  ) => {
    const { projectId, stageA, owner } = await projectWith(userCount);
    const leadId = await makeLead(projectId, stageA, await ownerOf(owner));
    const ruleId = randomUUID();
    await withSystem(projectId, (tx) =>
      tx.insert(automationRules).values({
        id: ruleId,
        projectId,
        trigger: 'new_lead',
        conditions: { sources: ['meta'] },
        actions: [action],
      }),
    );
    await runRules({ projectId, leadId, kind: 'new_lead', source: 'meta', now });
    expect(await runCount(projectId, ruleId)).toBe(1);
    const [task] = await withSystem(projectId, (tx) =>
      tx
        .select({ assigneeId: tasks.assigneeId, dueAt: tasks.dueAt })
        .from(tasks)
        .where(eq(tasks.leadId, leadId)),
    );
    return { owner, task, leadOwner: (await leadOf(projectId, leadId))?.ownerId };
  };
  const createTask = { kind: 'create_task', title: 'Call back' };
  const aManager = async () => (await seedUser({ role: 'manager' })).id;

  it('assign does nothing with several client users, and leaves an owned lead alone', async () => {
    expect((await run(2, { kind: 'assign' }, () => null)).leadOwner).toBeNull();
    const second = await run(2, { kind: 'assign' }, (owner) => owner);
    expect(second.leadOwner).toBe(second.owner);
  });

  it('a task on an unowned lead goes to the only user, waits out a closed night, and leaves the lead', async () => {
    const r = await run(1, createTask, () => null, closedNow());
    expect(r.task?.assigneeId).toBe(r.owner);
    expect(r.task?.dueAt?.toISOString()).toBe(mondayOpen().toISOString());
    expect(r.leadOwner).toBeNull();
  });

  it('a task on an unowned lead is unassigned when there are several users', async () => {
    const r = await run(2, createTask, () => null);
    expect(r.task).toMatchObject({ assigneeId: null });
  });

  it('a new task never goes to a manager who still owns an old lead', async () => {
    const one = await run(1, createTask, aManager);
    expect(one.task?.assigneeId).toBe(one.owner);
    expect((await run(2, createTask, aManager)).task).toMatchObject({ assigneeId: null });
  });
});
