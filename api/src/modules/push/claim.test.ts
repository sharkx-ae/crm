import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { rawClient, seedWorld, type World } from '../../../tests/helpers/db.ts';
import { registerPhone } from '../../../tests/helpers/push.ts';
import { getPool } from '../../db/index.ts';
import { notify } from '../notifications/index.ts';
import { dispatchPush } from './dispatch.ts';
import type { Ticket } from './expo.ts';
import type { PushMessage } from './payload.ts';

// M22-06: two workers run the job at once during a deploy, and either can die half way. A bell row is claimed before
// anything is sent, so no push goes out twice. Each run here has its own database connection from the pool.
const db = rawClient();
let w: World;
const tok = () => `ExponentPushToken[${randomUUID().replace(/-/g, '').slice(0, 22)}]`;
const ok = (n: number): Ticket[] => Array.from({ length: n }, () => ({ status: 'ok' }));

beforeAll(async () => {
  await db.connect();
  w = await seedWorld();
});
afterAll(async () => {
  await db.end();
  await getPool().end();
});
beforeEach(async () => {
  await db.query('update notifications set pushed_at = now() where pushed_at is null');
  await db.query('delete from device_tokens');
  await registerPhone(w.manager, { token: tok(), platform: 'ios' });
});

const bells = async (n: number) => {
  const refs: string[] = [];
  for (let i = 0; i < n; i++) {
    refs.push(randomUUID());
    await notify({
      projectId: w.a.projectId,
      userIds: [w.manager],
      kind: 'new_lead',
      refId: refs[i] as string,
    });
  }
  return refs;
};
const open = async () =>
  Number(
    (
      await db.query<{ n: string }>(
        'select count(*)::text n from notifications where pushed_at is null',
      )
    ).rows[0]?.n,
  );

describe('two runs at once (M22-06)', () => {
  it('a second run started while the first is sending sends nothing', async () => {
    await bells(3);
    const second: PushMessage[] = [];
    const first: PushMessage[] = [];
    await dispatchPush({
      send: async (m) => {
        first.push(...m);
        await dispatchPush({ send: async (x) => (second.push(...x), ok(x.length)) });
        return ok(m.length);
      },
    });
    expect(first).toHaveLength(3);
    expect(second).toHaveLength(0);
  });

  it('two runs started together send every row exactly once', async () => {
    const refs = await bells(20);
    const sent: PushMessage[] = [];
    const send = async (m: PushMessage[]) => (sent.push(...m), ok(m.length));
    await Promise.all([dispatchPush({ send }), dispatchPush({ send })]);
    expect(sent.map((m) => m.data.refId).sort()).toEqual([...refs].sort());
  });

  it('a row another connection holds is passed over, not waited for', async () => {
    const [held, free] = (await bells(2)) as [string, string];
    const other = rawClient();
    await other.connect();
    try {
      await other.query('begin');
      await other.query('select id from notifications where ref_id = $1 for update', [held]);
      const sent: PushMessage[] = [];
      await dispatchPush({ send: async (m) => (sent.push(...m), ok(m.length)) });
      expect(sent.map((m) => m.data.refId)).toEqual([free]);
    } finally {
      await other.query('rollback');
      await other.end();
    }
    expect(await open()).toBe(1); // left for the next run
  });

  it('an old row another connection holds does not hold up the pushes: it is closed by a later run', async () => {
    const [old, fresh] = (await bells(2)) as [string, string];
    await db.query(
      "update notifications set created_at = now() - interval '2 hours' where ref_id = $1",
      [old],
    );
    const other = rawClient();
    await other.connect();
    try {
      await other.query('begin');
      await other.query('select id from notifications where ref_id = $1 for update', [old]);
      const sent: PushMessage[] = [];
      await dispatchPush({ send: async (m) => (sent.push(...m), ok(m.length)) });
      expect(sent.map((m) => m.data.refId)).toEqual([fresh]);
    } finally {
      await other.query('rollback');
      await other.end();
    }
    await dispatchPush({ send: async (m) => ok(m.length) });
    expect(await open()).toBe(0);
  }, 5000);

  it('no lock is held and no transaction is open while Expo is asked', async () => {
    const [ref] = (await bells(1)) as [string];
    await dispatchPush({
      send: async (m) => {
        await db.query('select id from notifications where ref_id = $1 for update nowait', [ref]);
        expect(getPool().totalCount).toBe(getPool().idleCount);
        return ok(m.length);
      },
    });
  });

  it('a run that dies after the claim does not send again: at most once', async () => {
    await bells(1);
    await expect(
      dispatchPush({
        send: async () => {
          throw new Error('the process died here');
        },
      }),
    ).rejects.toThrow();
    const sent: PushMessage[] = [];
    await dispatchPush({ send: async (m) => (sent.push(...m), ok(m.length)) });
    expect(sent).toHaveLength(0);
    expect(await open()).toBe(0);
  });
});

describe('one run is bounded and fair between client projects', () => {
  const projectCount = async () =>
    Number((await db.query<{ n: string }>('select count(*)::text n from projects')).rows[0]?.n);
  const rowsIn = async (projectId: string, n: number) => {
    for (let i = 0; i < n; i++)
      await notify({ projectId, userIds: [w.manager], kind: 'new_lead', refId: randomUUID() });
  };
  const run = async (opts: { now?: Date; perProject: number; maxRows: number }) => {
    const sent: PushMessage[] = [];
    await dispatchPush({ ...opts, send: async (m) => (sent.push(...m), ok(m.length)) });
    return sent.map((m) => m.data.projectId);
  };

  it('a busy project does not take the run from a quiet one, and the rest of the run is used', async () => {
    const now = new Date();
    const ids = (await db.query<{ id: string }>('select id from projects order by id')).rows.map(
      (r) => r.id,
    );
    const n = await projectCount();
    // The busy one is the one this minute's run comes to first: that is the unfair case.
    const start = Math.floor(now.getTime() / 60_000) % n;
    const order = [...ids.slice(start), ...ids.slice(0, start)];
    const [busy, quiet] = [w.a.projectId, w.b.projectId].sort(
      (x, y) => order.indexOf(x) - order.indexOf(y),
    ) as [string, string];
    await rowsIn(busy, 4 * n);
    await rowsIn(quiet, 1);
    const got = await run({ now, perProject: 3 * n, maxRows: 2 * n });
    expect(got.filter((p) => p === quiet)).toHaveLength(1);
    expect(got).toHaveLength(2 * n); // never more than a run may take
  });

  it('the old rows of every project are closed also when the run is full', async () => {
    await rowsIn(w.a.projectId, 1);
    await rowsIn(w.b.projectId, 1);
    await db.query(
      "update notifications set created_at = now() - interval '2 hours' where pushed_at is null",
    );
    await rowsIn(w.a.projectId, 1);
    await rowsIn(w.b.projectId, 1);
    expect(await run({ perProject: 5, maxRows: 1 })).toHaveLength(1);
    expect(await open()).toBe(1); // only the new row that did not fit
  });
});
