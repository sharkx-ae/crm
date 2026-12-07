import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { rawClient } from '../../../tests/helpers/db.ts';
import { getPool } from '../../db/index.ts';
import { withSystem } from '../../lib/tenant/index.ts';
import { contacts } from '../contacts/schema.ts';
import { leads } from '../leads/schema.ts';
import { projects } from '../projects/schema.ts';
import { runRules } from './engine.ts';
import { automationRules } from './schema.ts';

// The pass reads enabled rules once, in created_at then id order. A test lead matches nothing.
// A move-stage action that calls back in does not run the pass again.

const db = rawClient();
let phoneSeq = 0;

beforeAll(async () => {
  await db.connect();
});

afterAll(async () => {
  await db.end();
  await getPool().end();
});

const phone = () => `+97155${String(++phoneSeq).padStart(7, '0')}`;

async function fresh() {
  const projectId = randomUUID();
  await withSystem(projectId, async (tx) => {
    await tx.insert(projects).values({ id: projectId, name: `Rules ${projectId.slice(0, 8)}` });
  });
  return projectId;
}

async function makeLead(
  projectId: string,
  over: { source?: 'meta' | 'website'; isTest?: boolean } = {},
) {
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
        source: over.source ?? 'meta',
        isTest: over.isTest ?? false,
      })
      .returning({ id: leads.id });
    if (!lead) throw new Error('lead');
    return lead.id;
  });
}

async function addRule(
  projectId: string,
  input: {
    id?: string;
    trigger: 'new_lead' | 'no_reply' | 'status_changed' | 'unreviewed';
    conditions: Record<string, unknown>;
    action?: Record<string, unknown>;
    enabled?: boolean;
    createdAt?: Date;
  },
) {
  const id = input.id ?? randomUUID();
  await withSystem(projectId, async (tx) => {
    await tx.insert(automationRules).values({
      id,
      projectId,
      trigger: input.trigger,
      conditions: input.conditions,
      actions: [input.action ?? { kind: 'notify' }],
      enabled: input.enabled ?? true,
      ...(input.createdAt ? { createdAt: input.createdAt } : {}),
    });
  });
  return id;
}

async function countOf(projectId: string, id: string) {
  const [row] = await withSystem(projectId, async (tx) => {
    return tx
      .select({ runCount: automationRules.runCount })
      .from(automationRules)
      .where(eq(automationRules.id, id));
  });
  return row?.runCount;
}

describe('runRules', () => {
  it('runs both rules on one new lead, created_at then id, and counts each once', async () => {
    const projectId = await fresh();
    const leadId = await makeLead(projectId);
    const at = new Date('2026-12-05T08:00:00.000Z');
    const early = '22222222-2222-4222-8222-222222222222';
    const lateSmall = '11111111-1111-4111-8111-111111111111';
    const lateBig = '44444444-4444-4444-8444-444444444444';
    await addRule(projectId, {
      id: early,
      trigger: 'new_lead',
      conditions: { sources: ['meta'] },
      createdAt: at,
    });
    await addRule(projectId, {
      id: lateBig,
      trigger: 'new_lead',
      conditions: { sources: ['meta'] },
      createdAt: new Date(at.getTime() + 1000),
    });
    await addRule(projectId, {
      id: lateSmall,
      trigger: 'new_lead',
      conditions: { sources: ['meta', 'website'] },
      createdAt: new Date(at.getTime() + 1000),
    });
    await addRule(projectId, {
      trigger: 'status_changed',
      conditions: { status: 'mql' },
      createdAt: at,
    });

    const seen: string[] = [];
    const ran = await runRules(
      { projectId, leadId, kind: 'new_lead', source: 'meta', now: at },
      {
        perform: async (_tx, effect) => {
          expect(effect.fromRule).toBe(true);
          seen.push(effect.ruleId);
        },
      },
    );

    expect(ran).toEqual([early, lateSmall, lateBig]);
    expect(seen).toEqual([early, lateSmall, lateBig]);
    expect(await countOf(projectId, early)).toBe(1);
    expect(await countOf(projectId, lateSmall)).toBe(1);
    expect(await countOf(projectId, lateBig)).toBe(1);
  });

  it('keeps a disabled rule at 0 and skips a source that is not listed', async () => {
    const projectId = await fresh();
    const leadId = await makeLead(projectId, { source: 'website' });
    const off = await addRule(projectId, {
      trigger: 'new_lead',
      conditions: { sources: ['website'] },
      enabled: false,
    });
    const other = await addRule(projectId, {
      trigger: 'new_lead',
      conditions: { sources: ['google'] },
    });
    const calls: string[] = [];
    const ran = await runRules(
      { projectId, leadId, kind: 'new_lead', source: 'website' },
      {
        perform: async (_tx, effect) => {
          calls.push(effect.ruleId);
        },
      },
    );
    expect(ran).toEqual([]);
    expect(calls).toEqual([]);
    expect(await countOf(projectId, off)).toBe(0);
    expect(await countOf(projectId, other)).toBe(0);
  });

  it('does not match a test lead', async () => {
    const projectId = await fresh();
    const leadId = await makeLead(projectId, { isTest: true });
    const id = await addRule(projectId, { trigger: 'new_lead', conditions: { sources: ['meta'] } });
    let called = false;
    const ran = await runRules(
      { projectId, leadId, kind: 'new_lead', source: 'meta' },
      {
        perform: async () => {
          called = true;
        },
      },
    );
    expect(ran).toEqual([]);
    expect(called).toBe(false);
    expect(await countOf(projectId, id)).toBe(0);
  });

  it('runs a move-stage rule once when the action calls back in', async () => {
    const projectId = await fresh();
    const leadId = await makeLead(projectId);
    const stageId = '33333333-3333-4333-8333-333333333333';
    const id = await addRule(projectId, {
      trigger: 'new_lead',
      conditions: { sources: ['meta'] },
      action: { kind: 'move_stage', stageId },
    });
    let calls = 0;
    let nested: string[] = ['pending'];
    const ran = await runRules(
      { projectId, leadId, kind: 'new_lead', source: 'meta' },
      {
        perform: async (_tx, effect) => {
          calls += 1;
          expect(effect.action).toEqual({ kind: 'move_stage', stageId });
          nested = await runRules(
            { projectId, leadId, kind: 'new_lead', source: 'meta' },
            {
              perform: async () => {
                throw new Error('re-entered');
              },
            },
          );
        },
      },
    );
    expect(calls).toBe(1);
    expect(nested).toEqual([]);
    expect(ran).toEqual([id]);
    expect(await countOf(projectId, id)).toBe(1);
  });

  it('does not pull a rule inserted during the pass into this pass', async () => {
    const projectId = await fresh();
    const leadId = await makeLead(projectId);
    const first = await addRule(projectId, {
      trigger: 'new_lead',
      conditions: { sources: ['meta'] },
    });
    let inserted = '';
    await runRules(
      { projectId, leadId, kind: 'new_lead', source: 'meta' },
      {
        perform: async (tx) => {
          inserted = randomUUID();
          await tx.insert(automationRules).values({
            id: inserted,
            projectId,
            trigger: 'new_lead',
            conditions: { sources: ['meta'] },
            actions: [{ kind: 'assign' }],
          });
        },
      },
    );
    expect(await countOf(projectId, first)).toBe(1);
    expect(await countOf(projectId, inserted)).toBe(0);
  });

  it('runs a status rule only for that status, and a timed rule only for its id', async () => {
    const projectId = await fresh();
    const leadId = await makeLead(projectId);
    const mql = await addRule(projectId, {
      trigger: 'status_changed',
      conditions: { status: 'mql' },
    });
    const sqlRule = await addRule(projectId, {
      trigger: 'status_changed',
      conditions: { status: 'sql' },
    });
    const waited = await addRule(projectId, { trigger: 'no_reply', conditions: { minutes: 15 } });
    const otherWait = await addRule(projectId, {
      trigger: 'no_reply',
      conditions: { minutes: 30 },
    });

    expect(
      await runRules(
        { projectId, leadId, kind: 'status_changed', status: 'sql' },
        { perform: async () => undefined },
      ),
    ).toEqual([sqlRule]);
    expect(await countOf(projectId, mql)).toBe(0);
    expect(await countOf(projectId, sqlRule)).toBe(1);

    expect(
      await runRules(
        { projectId, leadId, kind: 'no_reply', ruleId: waited },
        { perform: async () => undefined },
      ),
    ).toEqual([waited]);
    expect(await countOf(projectId, waited)).toBe(1);
    expect(await countOf(projectId, otherWait)).toBe(0);
  });

  it('a rule that throws rolls back and the next rule still runs', async () => {
    const projectId = await fresh();
    const leadId = await makeLead(projectId);
    const at = new Date('2026-12-05T09:00:00.000Z');
    const early = await addRule(projectId, {
      trigger: 'new_lead',
      conditions: { sources: ['meta'] },
      createdAt: at,
    });
    const late = await addRule(projectId, {
      trigger: 'new_lead',
      conditions: { sources: ['meta'] },
      createdAt: new Date(at.getTime() + 1000),
    });
    const planted = randomUUID();
    const secret = '+971501112233';

    const ran = await runRules(
      { projectId, leadId, kind: 'new_lead', source: 'meta', now: at },
      {
        perform: async (tx, effect) => {
          if (effect.ruleId !== early) return;
          await tx.insert(automationRules).values({
            id: planted,
            projectId,
            trigger: 'new_lead',
            conditions: { sources: ['meta'] },
            actions: [{ kind: 'notify' }],
          });
          throw new Error(`owner ${secret}`);
        },
      },
    );

    expect(ran).toEqual([late]);
    expect(await countOf(projectId, early)).toBe(0);
    expect(await countOf(projectId, late)).toBe(1);
    expect(await countOf(projectId, planted)).toBeUndefined();
    const logged = await db.query<{ message: string; context: string }>(
      `select message, context::text as context from error_log
       where fingerprint = 'automation:rule' and context->>'ruleId' = $1`,
      [early],
    );
    expect(logged.rows).toHaveLength(1);
    expect(logged.rows[0]?.message).toBe('Error');
    expect(JSON.stringify(logged.rows[0])).not.toContain(secret);
  });

  it('skips a rule whose stored shape is not one action', async () => {
    const projectId = await fresh();
    const leadId = await makeLead(projectId);
    const bad = await addRule(projectId, {
      trigger: 'new_lead',
      conditions: { sources: ['meta'], note: 'no' },
    });
    const ran = await runRules(
      { projectId, leadId, kind: 'new_lead', source: 'meta' },
      {
        perform: async () => {
          throw new Error('bad rule ran');
        },
      },
    );
    expect(ran).toEqual([]);
    expect(await countOf(projectId, bad)).toBe(0);
  });
});
