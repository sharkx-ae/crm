import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ensureSuperAdmin, rawClient } from '../../../tests/helpers/db.ts';
import { boardResponse } from '../../contracts/pipeline.ts';
import { getPool } from '../../db/index.ts';
import { CLIENTS } from '../../db/seed/data.ts';
import { seed } from '../../db/seed.ts';
import type { ResolvedSession } from '../../lib/http/route.ts';
import { board, moveLeadStage } from './service.ts';

// The board lists each stage newest arrival first: a lead dropped on a stage lands on top of it, and stays there after
// a reload (coalesce(stage_changed_at, created_at) desc). Before this, a column was ordered by creation date only, so a
// dropped card went to its creation-date place and the person saw it jump.

const NOW = new Date('2026-11-25T12:00:00.000Z');
const db = rawClient();
let staff: ResolvedSession;
let projectId: string;

beforeAll(async () => {
  await db.connect();
  await seed({ appEnv: 'local', password: 'Seed-password-2026', reset: true, now: NOW });
  staff = {
    userId: await ensureSuperAdmin(),
    role: 'super_admin',
    projectIds: [],
    locale: 'en',
    stage: 'active',
    sessionId: 'test',
    name: 'Test',
    email: 'test@test.local',
  };
  const { rows } = await db.query<{ id: string; name: string }>('select id, name from projects');
  projectId = rows.find((r) => r.name === CLIENTS[0]?.name)?.id as string;
});

afterAll(async () => {
  await db.end();
  await getPool().end();
});

const column = (b: Awaited<ReturnType<typeof board>>, stageId: string) => {
  const c = b.columns.find((x) => x.stage.id === stageId);
  if (!c) throw new Error('no such column');
  return c;
};

describe('the board orders a stage newest arrival first', () => {
  it('a dropped card lands on top of its new stage, ahead of the one that was there, and stays after a reload', async () => {
    const before = await board(staff, projectId);
    const [from, to] = before.columns.filter((c) => c.cards.length >= 2);
    if (!from || !to) throw new Error('the seed needs two stages with cards');
    // The card at the BOTTOM of the source column: the old order (by creation date) would drop it at the bottom of
    // the target too, so only a stage-arrival order puts it first.
    const moving = from.cards.at(-1);
    const previousTop = to.cards[0];
    if (!moving || !previousTop) throw new Error('no cards');

    const res = await moveLeadStage(staff, projectId, moving.id, to.stage.id);
    expect(res.changed).toBe(true);

    const after = await board(staff, projectId);
    const target = column(after, to.stage.id);
    expect(target.cards[0]?.id).toBe(moving.id);
    expect(target.cards[1]?.id).toBe(previousTop.id);
    expect(target.total).toBe(to.total + 1);
    expect(column(after, from.stage.id).total).toBe(from.total - 1);
    expect(column(after, from.stage.id).cards.map((c) => c.id)).not.toContain(moving.id);

    // a second, fresh read gives the same order (it is stored, not an accident of the first)
    const again = await board(staff, projectId);
    expect(column(again, to.stage.id).cards.map((c) => c.id)).toEqual(
      target.cards.map((c) => c.id),
    );
  });

  it('the last one dropped is on top; moving it back puts it on top of the first stage, not in its old place', async () => {
    const start = await board(staff, projectId);
    const [a, b] = start.columns.filter((c) => c.cards.length >= 3);
    if (!a || !b) throw new Error('the seed needs two stages with three cards');
    const x = a.cards[1];
    const y = a.cards[2];
    if (!x || !y) throw new Error('no cards');

    await moveLeadStage(staff, projectId, x.id, b.stage.id);
    await moveLeadStage(staff, projectId, y.id, b.stage.id);
    const mid = column(await board(staff, projectId), b.stage.id).cards.map((c) => c.id);
    expect(mid.slice(0, 2)).toEqual([y.id, x.id]);

    await moveLeadStage(staff, projectId, x.id, a.stage.id);
    const back = column(await board(staff, projectId), a.stage.id).cards.map((c) => c.id);
    expect(back[0]).toBe(x.id);
  });

  it('dropping a card on the stage it is already in changes nothing', async () => {
    const start = await board(staff, projectId);
    const c = start.columns.find((col) => col.cards.length >= 2);
    if (!c) throw new Error('no stage');
    const order = c.cards.map((x) => x.id);
    const res = await moveLeadStage(staff, projectId, order[1] as string, c.stage.id);
    expect(res.changed).toBe(false);
    expect(column(await board(staff, projectId), c.stage.id).cards.map((x) => x.id)).toEqual(order);
  });

  it('every card says where the lead came from and when, and the source filter agrees with it', async () => {
    const start = await board(staff, projectId);
    const cards = start.columns.flatMap((c) => c.cards);
    const [first] = cards;
    if (!first) throw new Error('no cards');
    expect(boardResponse.safeParse(start).success).toBe(true);
    const only = await board(staff, projectId, { source: first.source });
    const shown = only.columns.flatMap((c) => c.cards);
    expect(shown.map((c) => c.id)).toContain(first.id);
    expect(shown.every((c) => c.source === first.source)).toBe(true);
    // the same clock as the lead itself
    const { rows } = await db.query<{ created_at: Date }>(
      'select created_at from leads where id = $1',
      [first.id],
    );
    expect(first.createdAt).toBe(rows[0]?.created_at.toISOString());
  });

  it('a test lead is not on the board and not in its counts, as on the Leads page', async () => {
    const before = await board(staff, projectId);
    const col = before.columns.find((c) => c.cards.length > 0);
    const card = col?.cards[0];
    if (!col || !card) throw new Error('no cards');
    await db.query('update leads set is_test = true where id = $1', [card.id]);
    try {
      const after = column(await board(staff, projectId), col.stage.id);
      expect(after.cards.map((c) => c.id)).not.toContain(card.id);
      expect(after.total).toBe(col.total - 1);
    } finally {
      await db.query('update leads set is_test = false where id = $1', [card.id]);
    }
  });

  it('the filters still apply on top of the new order', async () => {
    const start = await board(staff, projectId);
    const col = start.columns.find((c) => c.cards.length >= 2);
    const top = col?.cards[0];
    if (!col || !top) throw new Error('no stage');
    const filtered = await board(staff, projectId, { status: top.status });
    const cards = column(filtered, col.stage.id).cards;
    expect(cards.length).toBeGreaterThan(0);
    expect(cards.every((c) => c.status === top.status)).toBe(true);
  });
});
