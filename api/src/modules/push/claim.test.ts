import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { rawClient, seedWorld, type World } from '../../../tests/helpers/db.ts';
import { getPool } from '../../db/index.ts';
import { notify } from '../notifications/index.ts';
import { registerDevice } from './devices.ts';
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
  await registerDevice({ userId: w.manager }, { token: tok(), platform: 'ios' });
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
