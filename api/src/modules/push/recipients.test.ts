import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { rawClient, seedWorld, type World } from '../../../tests/helpers/db.ts';
import { registerPhone } from '../../../tests/helpers/push.ts';
import { getPool } from '../../db/index.ts';
import { notify } from '../notifications/index.ts';
import { dispatchPush } from './dispatch.ts';
import type { PushMessage } from './payload.ts';

// M22-08: the bell row is up to ten minutes old, so who may be told is checked again when it is sent.
const db = rawClient();
let w: World;
const tok = () => `ExponentPushToken[${randomUUID().replace(/-/g, '').slice(0, 22)}]`;

beforeAll(async () => {
  await db.connect();
});
afterAll(async () => {
  await db.end();
  await getPool().end();
});
// Each case changes a person, so each has its own.
beforeEach(async () => {
  w = await seedWorld();
  await db.query('update notifications set pushed_at = now() where pushed_at is null');
  await db.query('delete from device_tokens');
});

const sentFor = async (userId: string, change: () => Promise<unknown>) => {
  await registerPhone(userId, { token: tok(), platform: 'ios' });
  await notify({
    projectId: w.a.projectId,
    userIds: [userId],
    kind: 'new_lead',
    refId: randomUUID(),
  });
  await change();
  const sent: PushMessage[] = [];
  await dispatchPush({
    send: async (m) => (sent.push(...m), m.map(() => ({ status: 'ok' as const }))),
  });
  return sent.length;
};
const nothing = async () => undefined;

describe('who still gets the push (M22-08)', () => {
  it('a member of the project does, and so do staff, who are members of none', async () => {
    expect(await sentFor(w.clientA, nothing)).toBe(1);
    expect(await sentFor(w.manager, nothing)).toBe(1);
  });

  it('a person disabled since gets nothing', async () => {
    const disable = () =>
      db.query("update users set status = 'disabled' where id = $1", [w.clientA]);
    expect(await sentFor(w.clientA, disable)).toBe(0);
  });

  it('a client user removed from the project since gets nothing', async () => {
    const remove = () =>
      db.query('delete from project_members where user_id = $1 and project_id = $2', [
        w.clientA,
        w.a.projectId,
      ]);
    expect(await sentFor(w.clientA, remove)).toBe(0);
  });
});
