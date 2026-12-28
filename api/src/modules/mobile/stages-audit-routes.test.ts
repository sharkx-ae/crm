import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { rawClient } from '../../../tests/helpers/db.ts';
import { asSession, freshIp } from '../../../tests/helpers/http.ts';
import { buildPhone, type PhoneRole } from '../../../tests/helpers/mobile.ts';
import type { PhoneAuditPage } from '../../contracts/audit.ts';
import type { Stage, StagesResponse } from '../../contracts/pipeline.ts';

// M17 S5 and M19 S3: the stages and the audit log on the phone, as the four people of M13 S2.
let phone: Awaited<ReturnType<typeof buildPhone>>;
const db = rawClient();

beforeAll(async () => {
  await db.connect();
  phone = await buildPhone();
});
afterAll(async () => {
  await db.end();
  await phone.close();
});

const stagesPath = (projectId: string, rest = '') => `/projects/${projectId}/stages${rest}`;
const addStage = async (projectId: string, name: string) => {
  const res = await phone.as('manager', 'POST', stagesPath(projectId), { projectId, name });
  expect(res.statusCode, res.body).toBe(200);
  return res.json() as Stage;
};
const list = async (projectId: string) =>
  ((await phone.as('manager', 'GET', stagesPath(projectId))).json() as StagesResponse).stages;
const audits = async () =>
  Number(
    (await db.query("select count(*) as n from audit_log where action like 'stage.%'")).rows[0].n,
  );
const stageRows = async (projectId: string) =>
  (
    await db.query(
      'select id, name, position from pipeline_stages where project_id = $1 order by position',
      [projectId],
    )
  ).rows;
const lastAudit = async () =>
  (
    await db.query(
      "select action, project_id, entity_id, actor_id from audit_log where action like 'stage.%' order by at desc limit 1",
    )
  ).rows[0];

describe('the stage routes', () => {
  let ids: string[];
  let other: string; // a stage of project B
  beforeAll(async () => {
    const { a, b } = phone.world;
    await db.query('update leads set stage_id = null where project_id = any($1)', [
      [a.projectId, b.projectId],
    ]);
    await db.query('delete from pipeline_stages where project_id = any($1)', [
      [a.projectId, b.projectId],
    ]);
    ids = [
      (await addStage(a.projectId, 'New')).id,
      (await addStage(a.projectId, 'Contacted')).id,
      (await addStage(a.projectId, 'Viewing')).id,
    ];
    other = (await addStage(b.projectId, 'New')).id;
  });

  it('the super admin and a manager list the stages exactly as the web does', async () => {
    const { a } = phone.world;
    await db.query('update leads set stage_id = $2 where id = $1', [a.leadId, ids[1]]);
    for (const role of ['superAdmin', 'manager'] as const) {
      const res = await phone.as(role, 'GET', stagesPath(a.projectId));
      expect(res.statusCode, res.body).toBe(200);
      expect((res.json() as StagesResponse).stages.map((s) => s.name)).toEqual([
        'New',
        'Contacted',
        'Viewing',
      ]);
      const theirs = await phone.app.inject({
        method: 'GET',
        url: stagesPath(a.projectId),
        headers: asSession(phone.tokens[role]),
        remoteAddress: freshIp(),
      });
      // leadCount is whatever the shared service says; the two answers must be the same.
      expect(res.json()).toEqual(theirs.json());
    }
  });

  it('a client user gets 403 on its own project and 404 on another, and nothing is written', async () => {
    const { a } = phone.world;
    const before = await stageRows(a.projectId);
    const count = await audits();
    const calls = [
      ['GET', stagesPath(a.projectId), undefined],
      ['POST', stagesPath(a.projectId), { projectId: a.projectId, name: 'Theirs' }],
      ['PUT', stagesPath(a.projectId, '/order'), { projectId: a.projectId, ids }],
      ['PATCH', stagesPath(a.projectId, `/${ids[0]}`), { projectId: a.projectId, name: 'Theirs' }],
      ['DELETE', stagesPath(a.projectId, `/${ids[0]}`), { projectId: a.projectId }],
    ] as const;
    for (const [method, path, body] of calls) {
      for (const [role, status] of [
        ['client', 403],
        ['otherClient', 404],
      ] as [PhoneRole, number][]) {
        const res = await phone.as(role, method, path, body);
        expect(res.statusCode, `${role} ${method} ${path}`).toBe(status);
      }
    }
    expect(await stageRows(a.projectId)).toEqual(before);
    expect(await audits()).toBe(count);
  });

  it('a stage of another client project used through this one is 404, a body naming another project is 422', async () => {
    const { a, b } = phone.world;
    const before = await stageRows(b.projectId);
    const count = await audits();
    const rename = await phone.as('manager', 'PATCH', stagesPath(a.projectId, `/${other}`), {
      projectId: a.projectId,
      name: 'Stolen',
    });
    expect(rename.statusCode).toBe(404);
    const remove = await phone.as('manager', 'DELETE', stagesPath(a.projectId, `/${other}`), {
      projectId: a.projectId,
    });
    expect(remove.statusCode).toBe(404);
    const wrong = await phone.as('manager', 'POST', stagesPath(a.projectId), {
      projectId: b.projectId,
      name: 'Stolen',
    });
    expect(wrong.statusCode).toBe(422);
    expect(await stageRows(b.projectId)).toEqual(before);
    expect(await audits()).toBe(count);
  });

  it('staff add, rename and move a stage, each audited once', async () => {
    const { a } = phone.world;
    let count = await audits();
    const added = await phone.as('superAdmin', 'POST', stagesPath(a.projectId), {
      projectId: a.projectId,
      name: 'Sent',
    });
    expect(added.statusCode, added.body).toBe(200);
    const id = (added.json() as Stage).id;
    expect(await audits()).toBe(++count);
    expect(await lastAudit()).toMatchObject({ action: 'stage.created', entity_id: id });

    const renamed = await phone.as('manager', 'PATCH', stagesPath(a.projectId, `/${id}`), {
      projectId: a.projectId,
      name: 'Contract sent',
    });
    expect(renamed.json()).toMatchObject({ id, name: 'Contract sent' });
    expect(await audits()).toBe(++count);
    expect(await lastAudit()).toMatchObject({ action: 'stage.renamed', entity_id: id });

    const order = [id, ...ids];
    const moved = await phone.as('manager', 'PUT', stagesPath(a.projectId, '/order'), {
      projectId: a.projectId,
      ids: order,
    });
    expect((moved.json() as StagesResponse).stages.map((s) => s.id)).toEqual(order);
    expect(await audits()).toBe(++count);
    expect(await lastAudit()).toMatchObject({ action: 'stage.reordered' });

    const gone = await phone.as('manager', 'DELETE', stagesPath(a.projectId, `/${id}`), {
      projectId: a.projectId,
    });
    expect(gone.statusCode, gone.body).toBe(200);
    expect(await audits()).toBe(++count);
    expect(await lastAudit()).toMatchObject({ action: 'stage.deleted', entity_id: id });
  });

  it('gives the reasons the app turns into words, and writes nothing', async () => {
    const { a, b } = phone.world;
    const count = await audits();
    const reason = async (
      method: 'POST' | 'PUT' | 'DELETE',
      path: string,
      body: unknown,
      status: number,
    ) => {
      const res = await phone.as('manager', method, path, body);
      expect(res.statusCode, res.body).toBe(status);
      return res.json().error.details.reason as string;
    };
    expect(
      await reason('POST', stagesPath(a.projectId), { projectId: a.projectId, name: 'new' }, 409),
    ).toBe('name_taken');
    expect(
      await reason(
        'PUT',
        stagesPath(a.projectId, '/order'),
        { projectId: a.projectId, ids: ids.slice(1) },
        422,
      ),
    ).toBe('stages');
    expect(
      await reason(
        'DELETE',
        stagesPath(a.projectId, `/${ids[1]}`),
        { projectId: a.projectId },
        422,
      ),
    ).toBe('move_to_required');
    expect(
      await reason('DELETE', stagesPath(b.projectId, `/${other}`), { projectId: b.projectId }, 409),
    ).toBe('last_stage');
    expect(await audits()).toBe(count);
  });

  it('a stage that holds only a test lead, or whose target is gone, answers move_to_required and keeps the lead', async () => {
    const { a } = phone.world;
    await db.query('update leads set is_test = true where id = $1', [a.leadId]);
    try {
      const count = await audits();
      for (const moveTo of [undefined, randomUUID(), other]) {
        const res = await phone.as('manager', 'DELETE', stagesPath(a.projectId, `/${ids[1]}`), {
          projectId: a.projectId,
          moveTo,
        });
        expect(res.statusCode, res.body).toBe(422);
        expect(res.json().error.details.reason).toBe('move_to_required');
      }
      const lead = await db.query('select stage_id from leads where id = $1', [a.leadId]);
      expect(lead.rows[0].stage_id).toBe(ids[1]);
      expect(await audits()).toBe(count);
    } finally {
      await db.query('update leads set is_test = false where id = $1', [a.leadId]);
    }
  });

  it('deleting a stage with leads moves them to the chosen one and loses none', async () => {
    const { a } = phone.world;
    const res = await phone.as('manager', 'DELETE', stagesPath(a.projectId, `/${ids[1]}`), {
      projectId: a.projectId,
      moveTo: ids[2],
    });
    expect(res.statusCode, res.body).toBe(200);
    const lead = await db.query('select stage_id from leads where id = $1', [a.leadId]);
    expect(lead.rows[0].stage_id).toBe(ids[2]);
    expect((await list(a.projectId)).map((s) => s.name)).toEqual(['New', 'Viewing']);
  });
});

describe('GET /m/v1/audit', () => {
  const entity = randomUUID();
  const SECRET = 'meta-marker-4f1c';
  const insert = (at: string, action: string, actor: string, projectId: string | null) =>
    db.query(
      `insert into audit_log (at, actor_kind, actor_id, project_id, action, entity, entity_id, meta)
       values ($1, 'user', $2, $3, $4, 'test', $5, $6)`,
      [at, actor, projectId, action, entity, JSON.stringify({ reason: SECRET, ids: [SECRET] })],
    );

  beforeAll(async () => {
    const { a, b, manager, superAdmin } = phone.world;
    await insert('2026-03-01T19:59:59.999Z', 'lead.updated', manager, a.projectId);
    await insert('2026-03-01T20:00:00.000Z', 'lead.created', manager, a.projectId);
    await insert('2026-03-02T19:59:59.999Z', 'lead.assigned', superAdmin, b.projectId);
    await insert('2026-03-02T20:00:00.000Z', 'lead.deleted', manager, null);
  });

  const web = (query: string) =>
    phone.app.inject({
      method: 'GET',
      url: `/audit${query}`,
      headers: asSession(phone.tokens.superAdmin),
      remoteAddress: freshIp(),
    });

  it('answers the super admin with exactly the web answer without meta, for the same filters', async () => {
    const { a, manager } = phone.world;
    // 2 March in Dubai (UTC+4).
    const day = 'from=2026-03-01T20:00:00.000Z&to=2026-03-02T19:59:59.999Z';
    for (const query of [
      '',
      `?${day}`,
      `?userId=${manager}`,
      `?projectId=${a.projectId}&action=lead.created`,
      '?limit=2',
    ]) {
      const [mine, theirs] = [
        await phone.as('superAdmin', 'GET', `/audit${query}`),
        await web(query),
      ];
      expect(mine.statusCode, mine.body).toBe(200);
      expect(theirs.statusCode, theirs.body).toBe(200);
      const full = theirs.json() as {
        entries: Record<string, unknown>[];
        nextCursor: string | null;
      };
      // Signing the test users in writes rows too, so the web page is the reference, not a list of ours.
      expect(mine.json()).toEqual({
        nextCursor: full.nextCursor,
        entries: full.entries.map(({ meta: _meta, ...entry }) => entry),
      });
    }
    const onDay = (await phone.as('superAdmin', 'GET', `/audit?${day}`)).json() as PhoneAuditPage;
    expect(onDay.entries.map((e) => e.action)).toEqual(['lead.assigned', 'lead.created']);
  });

  it('never sends meta, although the entries have it', async () => {
    const res = await phone.as(
      'superAdmin',
      'GET',
      `/audit?from=2026-03-01T00:00:00.000Z&to=2026-03-03T00:00:00.000Z`,
    );
    const theirs = await web('?from=2026-03-01T00:00:00.000Z&to=2026-03-03T00:00:00.000Z');
    expect(theirs.body).toContain(SECRET);
    expect(res.json().entries).toHaveLength(4);
    expect(res.body).not.toContain('"meta"');
    expect(res.body).not.toContain(SECRET);
  });

  it('pages on with the cursor', async () => {
    const range = 'from=2026-03-01T00:00:00.000Z&to=2026-03-03T00:00:00.000Z&limit=3';
    const first = (await phone.as('superAdmin', 'GET', `/audit?${range}`)).json() as PhoneAuditPage;
    const next = await phone.as('superAdmin', 'GET', `/audit?${range}&cursor=${first.nextCursor}`);
    expect(next.body).not.toContain('"meta"');
    expect((next.json() as PhoneAuditPage).entries.map((e) => e.action)).toEqual(['lead.updated']);
  });

  it('a manager and both client users get 403, with nothing of the log in the answer', async () => {
    const { a } = phone.world;
    for (const role of ['manager', 'client', 'otherClient'] as const) {
      for (const query of ['', `?projectId=${a.projectId}`]) {
        const res = await phone.as(role, 'GET', `/audit${query}`);
        expect(res.statusCode, role).toBe(403);
        expect(res.body).not.toContain('entries');
      }
    }
  });

  it('refuses a bad filter as the web does', async () => {
    expect((await phone.as('superAdmin', 'GET', '/audit?userId=nobody')).statusCode).toBe(422);
    expect((await phone.as('superAdmin', 'GET', '/audit?cursor=abc')).statusCode).toBe(422);
  });
});
