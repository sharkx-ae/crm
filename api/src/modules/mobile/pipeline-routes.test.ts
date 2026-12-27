import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { rawClient } from '../../../tests/helpers/db.ts';
import { buildPhone } from '../../../tests/helpers/mobile.ts';
import type { BoardResponse } from '../../contracts/pipeline.ts';

// M14 S1: the board and a move on the phone, as the four people of M13 S2.
let phone: Awaited<ReturnType<typeof buildPhone>>;
let stages: { id: string; name: string }[];
let foreign: string;
const db = rawClient();

const addStage = async (projectId: string, name: string, position: number) =>
  (
    await db.query(
      `insert into pipeline_stages (project_id, name, position) values ($1, $2, $3)
       on conflict (project_id, position) do update set name = excluded.name returning id, name`,
      [projectId, name, position],
    )
  ).rows[0] as { id: string; name: string };

beforeAll(async () => {
  await db.connect();
  phone = await buildPhone();
  const { a, b } = phone.world;
  stages = [await addStage(a.projectId, 'New', 1), await addStage(a.projectId, 'Contacted', 2)];
  foreign = (await addStage(b.projectId, 'New', 1)).id;
});
afterAll(async () => {
  await db.end();
  await phone.close();
});
// 21:30 UTC on 20 December is already 21 December in Dubai.
beforeEach(async () => {
  const { a } = phone.world;
  await db.query("update projects set timezone = 'Asia/Dubai' where id = $1", [a.projectId]);
  await db.query(
    "update leads set stage_id = $2, is_test = false, created_at = '2026-12-20T21:30:00Z' where id = $1",
    [a.leadId, stages[0]?.id],
  );
});

const boardPath = (projectId: string, query = '') => `/projects/${projectId}/pipeline${query}`;
const movePath = (projectId: string, leadId: string) =>
  `/projects/${projectId}/leads/${leadId}/stage`;
const shown = (body: BoardResponse) =>
  body.columns.map((c) => [c.stage.name, c.total, c.cards.map((x) => x.id)]);
const audits = async (leadId: string) =>
  Number(
    (
      await db.query(
        "select count(*) as n from audit_log where action = 'lead.stage_changed' and entity_id = $1",
        [leadId],
      )
    ).rows[0].n,
  );

describe('GET /m/v1/projects/:projectId/pipeline', () => {
  it('the super admin and a manager read every stage with its total and cards', async () => {
    const { a } = phone.world;
    for (const role of ['superAdmin', 'manager'] as const) {
      const res = await phone.as(role, 'GET', boardPath(a.projectId));
      expect(res.statusCode, res.body).toBe(200);
      expect(shown(res.json()).slice(0, 2)).toEqual([
        ['New', 1, [a.leadId]],
        ['Contacted', 0, []],
      ]);
    }
  });

  it('a day is the client project own calendar day', async () => {
    const { a } = phone.world;
    const total = async (day: string) => {
      const res = await phone.as(
        'manager',
        'GET',
        boardPath(a.projectId, `?from=${day}&to=${day}`),
      );
      return (res.json() as BoardResponse).columns.reduce((n, c) => n + c.total, 0);
    };
    expect(await total('2026-12-20')).toBe(0);
    expect(await total('2026-12-21')).toBe(1);
  });

  it('a client user gets 403 on its own client project and 404 on another', async () => {
    const { a } = phone.world;
    expect((await phone.as('client', 'GET', boardPath(a.projectId))).statusCode).toBe(403);
    expect((await phone.as('otherClient', 'GET', boardPath(a.projectId))).statusCode).toBe(404);
  });

  it('bad filters are refused as on the web', async () => {
    const { a } = phone.world;
    const bad = boardPath(a.projectId, '?from=2026-12-22&to=2026-12-21');
    expect((await phone.as('manager', 'GET', bad)).statusCode).toBe(422);
  });
});

describe('POST /m/v1/projects/:projectId/leads/:leadId/stage', () => {
  it('staff move a lead: one audit row, the same status, and the board follows', async () => {
    const { a } = phone.world;
    const status = async () =>
      (await db.query('select status from leads where id = $1', [a.leadId])).rows[0].status;
    const was = await status();
    for (const [role, to] of [
      ['manager', stages[1]],
      ['superAdmin', stages[0]],
    ] as const) {
      const before = await audits(a.leadId);
      const res = await phone.as(role, 'POST', movePath(a.projectId, a.leadId), {
        projectId: a.projectId,
        stageId: to?.id,
      });
      expect(res.statusCode, res.body).toBe(200);
      expect(res.json()).toEqual({ leadId: a.leadId, stageId: to?.id, changed: true });
      expect(await audits(a.leadId)).toBe(before + 1);
      const board = shown((await phone.as(role, 'GET', boardPath(a.projectId))).json());
      expect(board.find(([name]) => name === to?.name)).toEqual([to?.name, 1, [a.leadId]]);
    }
    expect(await status()).toBe(was);
  });

  it('a client user cannot, on its own client project (403) or another (404)', async () => {
    const { a } = phone.world;
    const body = { projectId: a.projectId, stageId: stages[1]?.id };
    const path = movePath(a.projectId, a.leadId);
    expect((await phone.as('client', 'POST', path, body)).statusCode).toBe(403);
    expect((await phone.as('otherClient', 'POST', path, body)).statusCode).toBe(404);
    const { rows } = await db.query('select stage_id from leads where id = $1', [a.leadId]);
    expect(rows[0].stage_id).toBe(stages[0]?.id);
  });

  it('a lead of another client project is 404; a stage that is gone or not ours is refused with its reason', async () => {
    const { a, b } = phone.world;
    const body = { projectId: a.projectId, stageId: stages[1]?.id };
    const other = await phone.as('manager', 'POST', movePath(a.projectId, b.leadId), body);
    expect(other.statusCode).toBe(404);
    for (const stageId of [randomUUID(), foreign]) {
      const res = await phone.as('manager', 'POST', movePath(a.projectId, a.leadId), {
        projectId: a.projectId,
        stageId,
      });
      expect(res.statusCode).toBe(422);
      expect(res.json().error).toMatchObject({ code: 'VALIDATION', details: { reason: 'stage' } });
    }
    const mixed = await phone.as('manager', 'POST', movePath(a.projectId, a.leadId), {
      ...body,
      projectId: b.projectId,
    });
    expect(mixed.statusCode).toBe(422);
  });
});
