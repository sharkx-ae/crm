import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { rawClient, seedWorld, type World } from '../../../tests/helpers/db.ts';
import { getPool } from '../../db/index.ts';
import { withSystem } from '../../lib/tenant/index.ts';
import { createSession, revokeAllSessions, revokeSession } from '../auth/sessions.ts';
import { notify } from '../notifications/index.ts';
import { registerDevice } from './devices.ts';
import { dispatchPush } from './dispatch.ts';
import type { PushMessage } from './payload.ts';

// M22-08: a phone is pushed to only while the session that registered it stands.
const db = rawClient();
let w: World;
const tok = () => `ExponentPushToken[${randomUUID().replace(/-/g, '').slice(0, 22)}]`;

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

const signIn = (userId: string, stage: 'active' | 'pending_2fa' = 'active') =>
  withSystem(null, (tx) => createSession(tx, userId, stage, new Date()));
/** A phone of `userId`, registered with a session of its own. */
const phone = async (userId: string, token = tok()) => {
  const session = await signIn(userId);
  await registerDevice({ userId, sessionId: session.id }, { token, platform: 'ios' });
  return { token, sessionId: session.id };
};
/** One new bell row for `userId`, then a run: the phones it was sent to. */
const pushedTo = async (userId: string) => {
  await notify({
    projectId: w.a.projectId,
    userIds: [userId],
    kind: 'new_lead',
    refId: randomUUID(),
  });
  const sent: PushMessage[] = [];
  await dispatchPush({
    send: async (m) => {
      sent.push(...m);
      return m.map(() => ({ status: 'ok' as const }));
    },
  });
  return sent.map((m) => m.to).sort();
};
const rows = async () =>
  (await db.query<{ token: string }>('select token from device_tokens')).rows.map((r) => r.token);
const set = (sessionId: string, column: string, value: string) =>
  db.query(`update sessions set ${column} = ${value} where id = $1`, [sessionId]);

describe('a phone and its session (M22-08)', () => {
  it('is pushed to while the session stands', async () => {
    const p = await phone(w.manager);
    expect(await pushedTo(w.manager)).toEqual([p.token]);
  });

  it('sign-out removes the phone of that session and no other', async () => {
    const gone = await phone(w.manager);
    const kept = await phone(w.manager);
    await withSystem(null, (tx) => revokeSession(tx, gone.sessionId));
    expect(await rows()).toEqual([kept.token]);
    expect(await pushedTo(w.manager)).toEqual([kept.token]);
  });

  it("revoking all of a person's sessions removes all their phones", async () => {
    await phone(w.manager);
    await phone(w.manager);
    const other = await phone(w.clientA);
    await withSystem(null, (tx) => revokeAllSessions(tx, w.manager));
    expect(await rows()).toEqual([other.token]);
    expect(await pushedTo(w.manager)).toEqual([]);
  });

  it.each([
    ['has been idle too long', 'idle_expires_at', "now() - interval '1 minute'"],
    ['is past its last day', 'expires_at', "now() - interval '1 minute'"],
    ['is not past the code step', 'stage', "'pending_2fa'"],
  ])('gets nothing when the session %s', async (_name, column, value) => {
    const p = await phone(w.manager);
    await set(p.sessionId, column, value);
    expect(await pushedTo(w.manager)).toEqual([]);
  });

  it('the same phone signed in by another person follows that session, not the old one', async () => {
    const first = await phone(w.manager);
    await phone(w.clientA, first.token);
    await withSystem(null, (tx) => revokeSession(tx, first.sessionId));
    expect(await pushedTo(w.manager)).toEqual([]);
    expect(await pushedTo(w.clientA)).toEqual([first.token]);
  });

  it('signing in again on the same phone moves it to the new session', async () => {
    const before = await phone(w.manager);
    await set(before.sessionId, 'idle_expires_at', "now() - interval '1 minute'");
    await phone(w.manager, before.token);
    expect(await pushedTo(w.manager)).toEqual([before.token]);
  });

  it('a phone registered before the column has no session and is still pushed to', async () => {
    const token = tok();
    await registerDevice({ userId: w.manager }, { token, platform: 'ios' });
    await withSystem(null, (tx) => revokeAllSessions(tx, w.manager));
    expect(await pushedTo(w.manager)).toEqual([token]);
  });
});
