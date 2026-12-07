import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { rawClient } from '../../../tests/helpers/db.ts';
import { asSession, buildTestApp, seedUser, signIn } from '../../../tests/helpers/http.ts';
import { getPool } from '../../db/index.ts';
import { setEmailTransport } from '../../lib/email/index.ts';
import { routeSpecs } from '../../lib/http/route.ts';
import { stopQueue } from '../../lib/queue/index.ts';
import { withSystem } from '../../lib/tenant/index.ts';
import { ingestLead } from '../leads/index.ts';
import { pipelineStages } from '../pipeline/schema.ts';
import { projects } from '../projects/schema.ts';
import { localToUtc } from '../tasks/time.ts';
import { automationRules } from './schema.ts';

// Rule routes (F12). Staff only. A save audits the rule id, the switch and the trigger, nothing about a lead.
// A new non-test lead and a real status change run matching rules after they commit.

let app: FastifyInstance;
let managerToken: string;
let clientToken: string;
let projectId: string;
let otherId: string;
let stageId: string;
let phoneSeq = 0;
const db = rawClient();

beforeAll(async () => {
  await db.connect();
  projectId = randomUUID();
  otherId = randomUUID();
  stageId = randomUUID();
  await withSystem(projectId, async (tx) => {
    await tx.insert(projects).values({ id: projectId, name: `Rules ${projectId.slice(0, 8)}` });
    await tx.insert(pipelineStages).values({ id: stageId, projectId, name: 'New', position: 0 });
  });
  await withSystem(otherId, async (tx) => {
    await tx.insert(projects).values({ id: otherId, name: `Rules ${otherId.slice(0, 8)}` });
  });
  const built = await buildTestApp();
  app = built.app;
  const manager = await seedUser({ role: 'manager' });
  managerToken = (await signIn(app, built.mail, manager.email)).token;
  const client = await seedUser({ role: 'client', projectId });
  clientToken = (await signIn(app, built.mail, client.email)).token;
});

afterAll(async () => {
  await app.close();
  await stopQueue();
  await db.end();
  setEmailTransport(undefined);
  await getPool().end();
});

const listUrl = (id: string) => `/projects/${id}/automation/rules`;
const ruleUrl = (id: string, ruleId: string) => `${listUrl(id)}/${ruleId}`;
const call = (
  method: 'GET' | 'POST' | 'PATCH',
  url: string,
  token = managerToken,
  payload?: object,
) => app.inject({ method, url, headers: asSession(token), payload });

const saved = async (id: string) =>
  (
    await db.query<{ meta: Record<string, unknown> }>(
      "select meta from audit_log where project_id = $1 and action = 'automation.rule_saved' order by at",
      [id],
    )
  ).rows;

const phone = () => `+97157${String(++phoneSeq).padStart(7, '0')}`;
const receivedAt = '2026-12-04T09:00:00.000Z';

const newLead = {
  trigger: 'new_lead' as const,
  conditions: { sources: ['meta'] as const },
  actions: [{ kind: 'notify' as const }],
  enabled: true,
};

async function runCount(project: string, id: string) {
  const [row] = await withSystem(project, (tx) =>
    tx
      .select({ runCount: automationRules.runCount })
      .from(automationRules)
      .where(eq(automationRules.id, id)),
  );
  return row?.runCount;
}

describe('automation rules', () => {
  it('lists none, then saves a rule and a toggle', async () => {
    expect((await call('GET', listUrl(projectId))).json()).toEqual({ rules: [] });
    const created = await call('POST', listUrl(projectId), managerToken, newLead);
    expect(created.statusCode, created.body).toBe(200);
    const rule = created.json() as { id: string; runCount: number; enabled: boolean };
    expect(rule.runCount).toBe(0);
    expect(rule.enabled).toBe(true);
    expect((await saved(projectId)).at(-1)?.meta).toEqual({
      ruleId: rule.id,
      enabled: true,
      trigger: 'new_lead',
    });

    const toggled = await call('PATCH', ruleUrl(projectId, rule.id), managerToken, {
      enabled: false,
    });
    expect(toggled.statusCode, toggled.body).toBe(200);
    expect(toggled.json()).toMatchObject({ id: rule.id, enabled: false, runCount: 0 });
    expect((await saved(projectId)).at(-1)?.meta).toEqual({
      ruleId: rule.id,
      enabled: false,
      trigger: 'new_lead',
    });

    const edited = await call('PATCH', ruleUrl(projectId, rule.id), managerToken, {
      trigger: 'status_changed',
      conditions: { status: 'mql' },
      actions: [{ kind: 'move_stage', stageId }],
      enabled: true,
    });
    expect(edited.statusCode, edited.body).toBe(200);
    expect(edited.json()).toMatchObject({
      trigger: 'status_changed',
      enabled: true,
      actions: [{ kind: 'move_stage', stageId }],
    });
    expect((await saved(projectId)).at(-1)?.meta).toEqual({
      ruleId: rule.id,
      enabled: true,
      trigger: 'status_changed',
    });
    const listed = (await call('GET', listUrl(projectId))).json() as { rules: { id: string }[] };
    expect(listed.rules.map((row) => row.id)).toContain(rule.id);
  });

  it('rejects a stage from another client and an unknown rule', async () => {
    const before = (await saved(projectId)).length;
    const missingStage = '33333333-3333-4333-8333-333333333333';
    const bad = await call('POST', listUrl(projectId), managerToken, {
      trigger: 'new_lead',
      conditions: { sources: ['meta'] },
      actions: [{ kind: 'move_stage', stageId: missingStage }],
    });
    expect(bad.statusCode).toBe(422);
    expect(
      (await call('PATCH', ruleUrl(projectId, missingStage), managerToken, { enabled: true }))
        .statusCode,
    ).toBe(404);
    expect(await saved(projectId)).toHaveLength(before);
  });

  it('a client cannot call any rule route', async () => {
    const before = (await saved(projectId)).length;
    expect((await call('GET', listUrl(projectId), clientToken)).statusCode).toBe(403);
    expect((await call('POST', listUrl(projectId), clientToken, newLead)).statusCode).toBe(403);
    expect(
      (await call('PATCH', ruleUrl(projectId, stageId), clientToken, { enabled: false }))
        .statusCode,
    ).toBe(403);
    expect((await call('GET', listUrl(otherId), clientToken)).statusCode).toBe(404);
    expect((await call('POST', listUrl(otherId), clientToken, newLead)).statusCode).toBe(404);
    expect(
      (await call('PATCH', ruleUrl(otherId, stageId), clientToken, { enabled: false })).statusCode,
    ).toBe(404);
    expect(await saved(projectId)).toHaveLength(before);
  });

  it('a new lead raises the run count, a replay and a test lead do not', async () => {
    const created = await call('POST', listUrl(otherId), managerToken, newLead);
    expect(created.statusCode, created.body).toBe(200);
    const ruleId = (created.json() as { id: string }).id;
    const number = phone();
    const first = await ingestLead({
      projectId: otherId,
      source: 'meta',
      phone: number,
      answers: {},
      receivedAt,
    });
    expect(first.created).toBe(true);
    expect(await runCount(otherId, ruleId)).toBe(1);
    const again = await ingestLead({
      projectId: otherId,
      source: 'meta',
      phone: number,
      answers: {},
      receivedAt,
    });
    expect(again.merged).toBe(true);
    expect(await runCount(otherId, ruleId)).toBe(1);
    await ingestLead({
      projectId: otherId,
      source: 'meta',
      phone: phone(),
      answers: {},
      receivedAt,
      isTest: true,
    });
    expect(await runCount(otherId, ruleId)).toBe(1);
  });

  it('a real status change runs the rule, and the same mark does not', async () => {
    const created = await call('POST', listUrl(otherId), managerToken, {
      trigger: 'status_changed',
      conditions: { status: 'sql' },
      actions: [{ kind: 'notify' }],
      enabled: true,
    });
    const ruleId = (created.json() as { id: string }).id;
    const lead = await ingestLead({
      projectId: otherId,
      source: 'website',
      phone: phone(),
      answers: {},
      receivedAt,
    });
    const marked = await call('POST', `/leads/${lead.leadId}/status`, managerToken, {
      projectId: otherId,
      to: 'mql',
    });
    expect(marked.statusCode, marked.body).toBe(200);
    expect(await runCount(otherId, ruleId)).toBe(0);
    const sql = await call('POST', `/leads/${lead.leadId}/status`, managerToken, {
      projectId: otherId,
      to: 'sql',
    });
    expect(sql.statusCode, sql.body).toBe(200);
    expect(await runCount(otherId, ruleId)).toBe(1);
    const repeat = await call('POST', `/leads/${lead.leadId}/status`, managerToken, {
      projectId: otherId,
      to: 'sql',
    });
    expect(repeat.statusCode, repeat.body).toBe(200);
    expect(await runCount(otherId, ruleId)).toBe(1);
  });

  it('a new lead arms an unreviewed rule across a closed night, and a mark cancels it', async () => {
    const created = await call('POST', listUrl(otherId), managerToken, {
      trigger: 'unreviewed',
      conditions: { hours: 1 },
      actions: [{ kind: 'notify' }],
      enabled: true,
    });
    expect(created.statusCode, created.body).toBe(200);
    const ruleId = (created.json() as { id: string }).id;
    const arrived = localToUtc('2026-12-04T19:00', 'Asia/Dubai');
    const lead = await ingestLead({
      projectId: otherId,
      source: 'meta',
      phone: phone(),
      answers: {},
      receivedAt: arrived.toISOString(),
    });
    const queued = await db.query<{ state: string; start_after: Date; rule_id: string }>(
      `select state, start_after, data->>'ruleId' as rule_id
       from pgboss.job
       where name = 'automation.timer' and data->>'leadId' = $1`,
      [lead.leadId],
    );
    expect(queued.rows).toHaveLength(1);
    expect(queued.rows[0]?.rule_id).toBe(ruleId);
    expect(queued.rows[0]?.state).toBe('created');
    expect(new Date(queued.rows[0]?.start_after ?? 0).toISOString()).toBe(
      localToUtc('2026-12-07T10:00', 'Asia/Dubai').toISOString(),
    );
    expect(await runCount(otherId, ruleId)).toBe(0);

    const marked = await call('POST', `/leads/${lead.leadId}/status`, managerToken, {
      projectId: otherId,
      to: 'mql',
    });
    expect(marked.statusCode, marked.body).toBe(200);
    const after = await db.query<{ state: string }>(
      `select state from pgboss.job
       where name = 'automation.timer' and data->>'leadId' = $1`,
      [lead.leadId],
    );
    expect(after.rows.map((row) => row.state)).toEqual(['cancelled']);
    expect(await runCount(otherId, ruleId)).toBe(0);

    const testLead = await ingestLead({
      projectId: otherId,
      source: 'meta',
      phone: phone(),
      answers: {},
      receivedAt: arrived.toISOString(),
      isTest: true,
    });
    const testJobs = await db.query<{ n: string }>(
      `select count(*) n from pgboss.job
       where name = 'automation.timer' and data->>'leadId' = $1`,
      [testLead.leadId],
    );
    expect(testJobs.rows[0]?.n).toBe('0');
  });

  it('a disabled rule stays at zero when a matching lead arrives', async () => {
    const created = await call('POST', listUrl(otherId), managerToken, {
      ...newLead,
      enabled: false,
    });
    const ruleId = (created.json() as { id: string }).id;
    await ingestLead({
      projectId: otherId,
      source: 'meta',
      phone: phone(),
      answers: {},
      receivedAt,
    });
    expect(await runCount(otherId, ruleId)).toBe(0);
  });

  it('asks can() for automation.manage; a save declares one audit row', () => {
    for (const key of [
      'GET /projects/:projectId/automation/rules',
      'POST /projects/:projectId/automation/rules',
      'PATCH /projects/:projectId/automation/rules/:ruleId',
    ]) {
      const spec = routeSpecs.get(key);
      if (!spec) throw new Error(`${key} not registered`);
      expect(
        (spec.action as (i: unknown) => unknown)({ params: { projectId, ruleId: stageId } }),
      ).toEqual({ action: 'automation.manage', projectId });
    }
    expect(routeSpecs.get('POST /projects/:projectId/automation/rules')?.audit).toBe('one');
    expect(routeSpecs.get('PATCH /projects/:projectId/automation/rules/:ruleId')?.audit).toBe(
      'one',
    );
  });
});
