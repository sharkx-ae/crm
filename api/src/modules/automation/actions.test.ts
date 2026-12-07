import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { rawClient } from '../../../tests/helpers/db.ts';
import { getPool } from '../../db/index.ts';
import { withSystem } from '../../lib/tenant/index.ts';
import { users } from '../auth/schema.ts';
import { contacts } from '../contacts/schema.ts';
import { assignLeadTx } from '../leads/index.ts';
import { leadEvents, leads } from '../leads/schema.ts';
import { notifications } from '../notifications/schema.ts';
import { pipelineStages } from '../pipeline/schema.ts';
import { projects } from '../projects/schema.ts';
import { tasks } from '../tasks/schema.ts';
import { localToUtc } from '../tasks/time.ts';
import { type RuleEvent, runRules } from './engine.ts';
import { automationRules } from './schema.ts';

// Real actions, not a stub. Each case is its own client so an extra new-lead rule cannot also fire.
// The clock is a Date we pass in. Round-robin only moves when assign runs on a lead that has no owner.

const db = rawClient();
let phoneSeq = 0;
let managerA = '';

beforeAll(async () => {
  await db.connect();
  managerA = randomUUID();
  const managerB = randomUUID();
  await withSystem(null, async (tx) => {
    await tx.insert(users).values([
      {
        id: managerA,
        email: `f12-a-${managerA.slice(0, 8)}@test.local`,
        name: 'Manager A',
        role: 'manager',
        status: 'active',
      },
      {
        id: managerB,
        email: `f12-b-${managerB.slice(0, 8)}@test.local`,
        name: 'Manager B',
        role: 'manager',
        status: 'active',
      },
    ]);
  });
});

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

async function projectWith(cursor: string) {
  const projectId = randomUUID();
  const stageA = randomUUID();
  const stageB = randomUUID();
  await withSystem(projectId, async (tx) => {
    await tx.insert(projects).values({
      id: projectId,
      name: `Actions ${projectId.slice(0, 8)}`,
      assignCursor: cursor,
    });
    await tx.insert(pipelineStages).values([
      { id: stageA, projectId, name: 'New', position: 0 },
      { id: stageB, projectId, name: 'Won', position: 1 },
    ]);
  });
  return { projectId, stageA, stageB };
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

async function cursorOf(projectId: string) {
  const [row] = await withSystem(projectId, (tx) =>
    tx.select({ cursor: projects.assignCursor }).from(projects).where(eq(projects.id, projectId)),
  );
  return row?.cursor ?? null;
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
    const { projectId, stageA, stageB } = await projectWith(managerA);
    const leadId = await makeLead(projectId, stageA, kind === 'assign' ? null : managerA);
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
      expect(lead?.ownerId).toBeTruthy();
      expect(await cursorOf(projectId)).toBe(lead?.ownerId);
      expect(lead?.ownerId).not.toBe(managerA);
      return;
    }

    expect(await cursorOf(projectId)).toBe(managerA);
    expect(lead?.ownerId).toBe(managerA);

    if (kind === 'notify') {
      const rows = await withSystem(projectId, (tx) =>
        tx
          .select({ userId: notifications.userId, kind: notifications.kind })
          .from(notifications)
          .where(and(eq(notifications.projectId, projectId), eq(notifications.refId, leadId))),
      );
      expect(rows).toEqual([{ userId: managerA, kind: 'rule' }]);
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
      expect(rows[0]).toMatchObject({ assigneeId: managerA, title: 'Call back' });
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

describe('rule actions and the round-robin cursor', () => {
  it('assign waits on the client row so two leads cannot take the same turn', async () => {
    const { projectId, stageA } = await projectWith(managerA);
    const leadId = await makeLead(projectId, stageA, null);
    await db.query('BEGIN');
    await db.query('SELECT id FROM projects WHERE id = $1 FOR UPDATE', [projectId]);
    let settled = false;
    let failure = '';
    const pending = withSystem(projectId, (tx) =>
      assignLeadTx(tx, { projectId, leadId, fromRule: true }),
    ).then(
      () => {
        settled = true;
      },
      (err: unknown) => {
        settled = true;
        failure = err instanceof Error ? err.message : 'failed';
      },
    );
    try {
      // A table-level lock check misses the row wait. If the row is not locked, assign finishes at once.
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(settled).toBe(false);
    } finally {
      await db.query('ROLLBACK');
    }
    await pending;
    expect(failure).toBe('');
    expect(settled).toBe(true);
  });

  it('assign leaves an owned lead and the cursor alone', async () => {
    const { projectId, stageA } = await projectWith(managerA);
    const leadId = await makeLead(projectId, stageA, managerA);
    const ruleId = randomUUID();
    await withSystem(projectId, (tx) =>
      tx.insert(automationRules).values({
        id: ruleId,
        projectId,
        trigger: 'new_lead',
        conditions: { sources: ['meta'] },
        actions: [{ kind: 'assign' }],
      }),
    );
    await runRules({
      projectId,
      leadId,
      kind: 'new_lead',
      source: 'meta',
      now: openNow(),
    });
    expect((await leadOf(projectId, leadId))?.ownerId).toBe(managerA);
    expect(await cursorOf(projectId)).toBe(managerA);
    expect(await runCount(projectId, ruleId)).toBe(1);
  });

  it('a task on an unowned lead peeks the next manager and waits out a closed night', async () => {
    const { projectId, stageA } = await projectWith(managerA);
    const leadId = await makeLead(projectId, stageA, null);
    const ruleId = randomUUID();
    await withSystem(projectId, (tx) =>
      tx.insert(automationRules).values({
        id: ruleId,
        projectId,
        trigger: 'new_lead',
        conditions: { sources: ['meta'] },
        actions: [{ kind: 'create_task', title: 'Call back' }],
      }),
    );
    await runRules({
      projectId,
      leadId,
      kind: 'new_lead',
      source: 'meta',
      now: closedNow(),
    });
    const [task] = await withSystem(projectId, (tx) =>
      tx
        .select({ assigneeId: tasks.assigneeId, dueAt: tasks.dueAt })
        .from(tasks)
        .where(eq(tasks.leadId, leadId)),
    );
    expect(task?.assigneeId).toBeTruthy();
    expect(task?.assigneeId).not.toBe(managerA);
    expect(task?.dueAt?.toISOString()).toBe(mondayOpen().toISOString());
    expect(await cursorOf(projectId)).toBe(managerA);
    expect((await leadOf(projectId, leadId))?.ownerId).toBeNull();
    expect(await runCount(projectId, ruleId)).toBe(1);
  });
});
