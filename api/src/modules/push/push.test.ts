import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { rawClient, seedWorld, type World } from '../../../tests/helpers/db.ts';
import { getPool } from '../../db/index.ts';
import { notify } from '../notifications/index.ts';
import { getPrefs, registerDevice, removeDevice, savePrefs } from './devices.ts';
import { dispatchPush } from './dispatch.ts';
import { sendExpoPush, type Ticket } from './expo.ts';
import { buildPush, type PushMessage } from './payload.ts';
import { inQuietHours } from './quiet-hours.ts';

const db = rawClient();
let w: World;
const tok = () => `ExponentPushToken[${randomUUID().replace(/-/g, '').slice(0, 22)}]`;
const NOW = new Date('2026-12-15T12:00:00Z'); // 16:00 in Dubai

beforeAll(async () => {
  await db.connect();
  w = await seedWorld();
});
afterAll(async () => {
  await db.end();
  await getPool().end();
});
// Other tests leave bell rows behind: close them so each case sees only its own.
beforeEach(async () => {
  await db.query('update notifications set pushed_at = now() where pushed_at is null');
  await db.query('delete from device_tokens where user_id = any($1)', [
    [w.manager, w.clientA, w.clientB],
  ]);
  await db.query('delete from push_prefs where user_id = any($1)', [
    [w.manager, w.clientA, w.clientB],
  ]);
});

const ok = (n: number): Ticket[] => Array.from({ length: n }, () => ({ status: 'ok' }));
const bell = async (userId: string, kind: 'new_lead' | 'task_due' | 'new_message' = 'new_lead') => {
  const refId = randomUUID();
  await notify({ projectId: w.a.projectId, userIds: [userId], kind, refId });
  const { rows } = await db.query<{ id: string }>(
    'select id from notifications where user_id = $1 and ref_id = $2',
    [userId, refId],
  );
  return { id: rows[0]?.id as string, refId };
};
const pushedAt = async (id: string) =>
  (
    await db.query<{ pushed_at: Date | null }>(
      'select pushed_at from notifications where id = $1',
      [id],
    )
  ).rows[0]?.pushed_at;

describe('quiet hours', () => {
  const dubai = { timezone: 'Asia/Dubai' };
  it("a window that crosses midnight covers the evening and the early morning, in the person's own zone", () => {
    const night = { quietStart: '22:00', quietEnd: '07:00', ...dubai };
    expect(inQuietHours(night, new Date('2026-12-15T18:30:00Z'))).toBe(true); // 22:30 Dubai
    expect(inQuietHours(night, new Date('2026-12-15T01:00:00Z'))).toBe(true); // 05:00 Dubai
    expect(inQuietHours(night, new Date('2026-12-15T12:00:00Z'))).toBe(false); // 16:00 Dubai
    expect(inQuietHours(night, new Date('2026-12-15T03:00:00Z'))).toBe(false); // 07:00 Dubai: end is exclusive
  });

  it('a same-day window, no window, an empty window and an unknown zone', () => {
    const day = { quietStart: '13:00', quietEnd: '15:00', ...dubai };
    expect(inQuietHours(day, new Date('2026-12-15T10:00:00Z'))).toBe(true); // 14:00 Dubai
    expect(inQuietHours(day, new Date('2026-12-15T12:00:00Z'))).toBe(false);
    expect(inQuietHours({ quietStart: null, quietEnd: null, ...dubai }, NOW)).toBe(false);
    expect(inQuietHours({ quietStart: '09:00', quietEnd: '09:00', ...dubai }, NOW)).toBe(false);
    expect(() =>
      inQuietHours({ quietStart: '22:00', quietEnd: '07:00', timezone: 'Not/AZone' }, NOW),
    ).not.toThrow();
  });
});

describe('what a push says', () => {
  it('is a kind and ids only: no name, number or message text can be in it', () => {
    const m = buildPush('ExponentPushToken[abcdefghij1234567890]', {
      kind: 'new_message',
      projectId: w.a.projectId,
      refId: randomUUID(),
    });
    expect(Object.keys(m).sort()).toEqual(['body', 'data', 'sound', 'title', 'to']);
    expect(Object.keys(m.data).sort()).toEqual(['kind', 'projectId', 'refId']);
    expect(m.body).toBe('Open YAN CRM to see it.');
    expect(JSON.stringify(m)).not.toMatch(/\+\d{6,}|@/);
  });

  it('R19 / M11: the two ticket kinds have their own titles and carry no ticket text', () => {
    const ref = randomUUID();
    const fresh = buildPush('ExponentPushToken[abcdefghij1234567890]', {
      kind: 'ticket_new',
      projectId: w.a.projectId,
      refId: ref,
    });
    const changed = buildPush('ExponentPushToken[abcdefghij1234567890]', {
      kind: 'ticket_status',
      projectId: w.a.projectId,
      refId: ref,
    });
    expect(fresh.title).toBe('New support ticket');
    expect(changed.title).toBe('Your support ticket was updated');
    for (const m of [fresh, changed]) {
      expect(Object.keys(m.data).sort()).toEqual(['kind', 'projectId', 'refId']);
      expect(m.body).toBe('Open YAN CRM to see it.');
    }
  });
});

describe('devices and preferences', () => {
  it('a token moves to the account that registers it, and only its owner can remove it', async () => {
    const token = tok();
    await registerDevice({ userId: w.manager }, { token, platform: 'android' });
    await registerDevice({ userId: w.clientA }, { token, platform: 'ios' }); // the phone changed hands
    const owner = () =>
      db.query<{ user_id: string }>('select user_id from device_tokens where token = $1', [token]);
    expect((await owner()).rows.map((r) => r.user_id)).toEqual([w.clientA]);
    await removeDevice({ userId: w.manager }, token); // not theirs any more: nothing happens
    expect((await owner()).rowCount).toBe(1);
    await removeDevice({ userId: w.clientA }, token);
    expect((await owner()).rowCount).toBe(0);
  });

  it('preferences default to notifications on, and round-trip', async () => {
    expect(await getPrefs({ userId: w.manager })).toEqual({
      muted: false,
      quietStart: null,
      quietEnd: null,
      timezone: 'UTC',
    });
    const saved = { muted: true, quietStart: '22:00', quietEnd: '07:00', timezone: 'Asia/Dubai' };
    await savePrefs({ userId: w.manager }, saved);
    expect(await getPrefs({ userId: w.manager })).toEqual(saved);
    expect(await getPrefs({ userId: w.clientA })).toMatchObject({ muted: false }); // someone else's are untouched
  });
});

describe('sending through Expo', () => {
  const msg = (to: string): PushMessage => ({
    to,
    title: 'x',
    body: '',
    sound: 'default',
    data: { kind: 'new_lead', projectId: randomUUID(), refId: null },
  });
  const answer = (status: number, body: unknown) => async () => ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  });

  it.each([429, 500, 503])(
    'a %i from Expo is an outage: the rows stay for the next minute',
    async (status) => {
      const out = await sendExpoPush([msg('a'), msg('b')], answer(status, {}));
      expect(out).toEqual([
        { status: 'error', error: 'network' },
        { status: 'error', error: 'network' },
      ]);
    },
  );

  it('a 400 or 401 will not pass by waiting: it is an error with no retry code', async () => {
    const out = await sendExpoPush([msg('a')], answer(401, {}));
    expect(out).toEqual([{ status: 'error', error: null }]);
  });

  it('a 200 reads one ticket per message, in order', async () => {
    const out = await sendExpoPush(
      [msg('a'), msg('b')],
      answer(200, {
        data: [{ status: 'ok' }, { status: 'error', details: { error: 'DeviceNotRegistered' } }],
      }),
    );
    expect(out).toEqual([{ status: 'ok' }, { status: 'error', error: 'DeviceNotRegistered' }]);
  });
});

describe('dispatch', () => {
  it("sends a new bell row to each of the person's phones once, and never again", async () => {
    const [a, b] = [tok(), tok()];
    await registerDevice({ userId: w.manager }, { token: a, platform: 'ios' });
    await registerDevice({ userId: w.manager }, { token: b, platform: 'android' });
    const row = await bell(w.manager);
    const seen: PushMessage[][] = [];
    const send = async (m: PushMessage[]) => (seen.push(m), ok(m.length));
    const first = await dispatchPush({ now: new Date(), send });
    expect(first).toMatchObject({ handled: 1, sent: 2, skipped: 0 });
    expect(seen[0]?.map((m) => m.to).sort()).toEqual([a, b].sort());
    expect(seen[0]?.[0]?.data).toEqual({
      kind: 'new_lead',
      projectId: w.a.projectId,
      refId: row.refId,
    });
    expect(await pushedAt(row.id)).not.toBeNull();
    const second = await dispatchPush({ now: new Date(), send });
    expect(second.handled).toBe(0);
    expect(seen).toHaveLength(1);
  });

  it('a muted person, quiet hours and no phone are skipped and closed, never retried', async () => {
    await registerDevice({ userId: w.manager }, { token: tok(), platform: 'ios' });
    await savePrefs(
      { userId: w.manager },
      { muted: true, quietStart: null, quietEnd: null, timezone: 'UTC' },
    );
    const muted = await bell(w.manager);

    await registerDevice({ userId: w.clientA }, { token: tok(), platform: 'ios' });
    await savePrefs(
      { userId: w.clientA },
      { muted: false, quietStart: '00:00', quietEnd: '23:59', timezone: 'UTC' },
    );
    const quiet = await bell(w.clientA);

    const nobody = await bell(w.clientB); // no phone registered
    const calls: number[] = [];
    const res = await dispatchPush({
      now: new Date(),
      send: async (m) => (calls.push(m.length), ok(m.length)),
    });
    expect(res).toMatchObject({ handled: 3, sent: 0, skipped: 3 });
    expect(calls).toEqual([]); // nothing reached the sender
    for (const r of [muted, quiet, nobody]) expect(await pushedAt(r.id)).not.toBeNull();
  });

  it('a token Expo says is dead is deleted', async () => {
    const dead = tok();
    await registerDevice({ userId: w.manager }, { token: dead, platform: 'android' });
    await bell(w.manager);
    const res = await dispatchPush({
      now: new Date(),
      send: async () => [{ status: 'error', error: 'DeviceNotRegistered' }],
    });
    expect(res.removedTokens).toBe(1);
    expect((await db.query('select 1 from device_tokens where token = $1', [dead])).rowCount).toBe(
      0,
    );
  });

  it('when Expo cannot be reached the row stays for the next minute, and is sent then', async () => {
    await registerDevice({ userId: w.manager }, { token: tok(), platform: 'ios' });
    const row = await bell(w.manager);
    const down = await dispatchPush({
      now: new Date(),
      send: async (m) => m.map(() => ({ status: 'error' as const, error: 'network' })),
    });
    expect(down.handled).toBe(0);
    expect(await pushedAt(row.id)).toBeNull();
    const up = await dispatchPush({ now: new Date(), send: async (m) => ok(m.length) });
    expect(up).toMatchObject({ handled: 1, sent: 1 });
    expect(await pushedAt(row.id)).not.toBeNull();
  });

  it('a row is retried only while no phone of its recipient got the push', async () => {
    await registerDevice({ userId: w.manager }, { token: tok(), platform: 'ios' });
    await registerDevice({ userId: w.manager }, { token: tok(), platform: 'android' });
    const row = await bell(w.manager);
    const half = await dispatchPush({
      now: new Date(),
      send: async (m) =>
        m.map((_, i) =>
          i === 0 ? { status: 'ok' as const } : { status: 'error' as const, error: 'network' },
        ),
    });
    expect(half.handled).toBe(1); // one phone has it: closed, not sent to that phone twice
    expect(await pushedAt(row.id)).not.toBeNull();
  });

  it('a row older than ten minutes is closed and never sent late', async () => {
    await registerDevice({ userId: w.manager }, { token: tok(), platform: 'ios' });
    const row = await bell(w.manager);
    await db.query(
      "update notifications set created_at = now() - interval '20 minutes' where id = $1",
      [row.id],
    );
    const calls: number[] = [];
    await dispatchPush({
      now: new Date(),
      send: async (m) => (calls.push(m.length), ok(m.length)),
    });
    expect(calls).toEqual([]);
    expect(await pushedAt(row.id)).not.toBeNull();
  });

  it('a recipient only ever gets pushes for their own rows', async () => {
    const mine = tok();
    const theirs = tok();
    await registerDevice({ userId: w.manager }, { token: mine, platform: 'ios' });
    await registerDevice({ userId: w.clientA }, { token: theirs, platform: 'ios' });
    await bell(w.manager, 'task_due');
    const sent: PushMessage[] = [];
    await dispatchPush({ now: new Date(), send: async (m) => (sent.push(...m), ok(m.length)) });
    expect(sent.map((m) => m.to)).toEqual([mine]);
    expect(sent[0]?.title).toBe('Task due');
  });
});
