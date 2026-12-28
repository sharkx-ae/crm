import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { rawClient, seedWorld, type World } from '../../../tests/helpers/db.ts';
import { getPool } from '../../db/index.ts';
import { notify } from '../notifications/index.ts';
import { registerDevice } from './devices.ts';
import { dispatchPush } from './dispatch.ts';
import type { Ticket } from './expo.ts';

// M22-09 and M22-10: what the minute-by-minute push job costs the database. The job runs while push is off too, so a
// minute with nobody to push to must be nearly free, and the first run after a release must close a heap of old bell
// rows in batches, not in one statement the database may cut off.
const counted = vi.hoisted(() => ({ calls: 0 }));
vi.mock('../../lib/tenant/index.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/tenant/index.ts')>();
  return {
    ...real,
    withSystem: ((...args: Parameters<typeof real.withSystem>) => {
      counted.calls += 1;
      return real.withSystem(...args);
    }) as typeof real.withSystem,
  };
});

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
});

const projectCount = async () =>
  Number((await db.query<{ n: string }>('select count(*)::text n from projects')).rows[0]?.n);

describe('push off: no phone registered (M22-09)', () => {
  it('does one cheap check and touches no client project', async () => {
    await notify({
      projectId: w.a.projectId,
      userIds: [w.manager],
      kind: 'new_lead',
      refId: randomUUID(),
    });
    counted.calls = 0;
    const res = await dispatchPush({
      now: new Date(),
      send: async () => {
        throw new Error('nothing may be sent');
      },
    });
    expect(res).toEqual({ handled: 0, sent: 0, skipped: 0, removedTokens: 0 });
    expect(counted.calls).toBe(1);
  });
});

describe('push on, nothing new (M22-09)', () => {
  it('uses one transaction per client project, not two', async () => {
    await registerDevice({ userId: w.manager }, { token: tok(), platform: 'ios' });
    counted.calls = 0;
    await dispatchPush({ now: new Date(), send: async (m) => ok(m.length) });
    expect(counted.calls).toBe(2 + (await projectCount())); // the phone check, the project list, then each project once
  });
});

describe('closing old bell rows in batches (M22-10)', () => {
  const old = async (n: number) => {
    for (let i = 0; i < n; i++)
      await notify({
        projectId: w.a.projectId,
        userIds: [w.manager],
        kind: 'new_lead',
        refId: randomUUID(),
      });
    await db.query(
      "update notifications set created_at = now() - interval '2 hours' where pushed_at is null and project_id = $1",
      [w.a.projectId],
    );
  };
  const open = async () =>
    Number(
      (
        await db.query<{ n: string }>(
          'select count(*)::text n from notifications where pushed_at is null',
        )
      ).rows[0]?.n,
    );

  it('closes at most a batch at a time and finishes over the next runs, sending none of them', async () => {
    await registerDevice({ userId: w.manager }, { token: tok(), platform: 'ios' });
    await old(25);
    const send = vi.fn(async (m: unknown[]) => ok(m.length));
    const opts = { now: new Date(), send, closeBatch: 10, maxBatches: 2 };
    await dispatchPush(opts);
    expect(await open()).toBe(5); // 2 batches of 10 this run
    await dispatchPush(opts);
    expect(await open()).toBe(0);
    expect(send).not.toHaveBeenCalled();
  });
});
