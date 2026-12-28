import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { rawClient, seedWorld, type World } from '../../../tests/helpers/db.ts';
import { getPool } from '../../db/index.ts';
import { notify } from '../notifications/index.ts';
import { registerDevice } from './devices.ts';
import { dispatchPush } from './dispatch.ts';
import { sendExpoPush } from './expo.ts';

// M22-07 and M22-11: what happens when Expo refuses, cannot be reached, is slow or answers nonsense. A fake answers;
// Expo is never called. The dispatch runs with the real sender on top of that fake.
const db = rawClient();
let w: World;
const TOKEN = 'ExponentPushToken[secretsecretsecret0001]';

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
  await db.query("delete from error_log where fingerprint like 'job:push.dispatch:%'");
  await registerDevice({ userId: w.manager }, { token: TOKEN, platform: 'ios' });
});

type Fake = Parameters<typeof sendExpoPush>[1];
const answer =
  (status: number, body: () => Promise<unknown>): Fake =>
  async () => ({ ok: status >= 200 && status < 300, status, json: body });
const json = (status: number, body: unknown) => answer(status, async () => body);

const bell = () =>
  notify({ projectId: w.a.projectId, userIds: [w.manager], kind: 'new_lead', refId: randomUUID() });
const run = (fake: Fake, timeoutMs?: number) =>
  dispatchPush({
    send: (m, onRefused) => sendExpoPush(m, fake, undefined, onRefused, timeoutMs),
  });
const open = async () =>
  Number(
    (
      await db.query<{ n: string }>(
        'select count(*)::text n from notifications where pushed_at is null',
      )
    ).rows[0]?.n,
  );
const logged = async () =>
  (
    await db.query<{ fingerprint: string; message: string; context: unknown }>(
      "select fingerprint, message, context from error_log where fingerprint like 'job:push.dispatch:%'",
    )
  ).rows;

const ticket = (error: string) => ({
  data: [{ status: 'error', message: `"${TOKEN}" is not allowed`, details: { error } }],
});

describe('a refusal is logged with its code (M22-07)', () => {
  it.each([
    [
      'wrong credentials for one message',
      json(200, ticket('InvalidCredentials')),
      'InvalidCredentials',
    ],
    ['a message too big', json(200, ticket('MessageTooBig')), 'MessageTooBig'],
    ['a 401', json(401, { errors: [{ code: 'UNAUTHORIZED', message: TOKEN }] }), 'UNAUTHORIZED'],
    ['a 400 without a code', json(400, {}), 'HTTP_400'],
    ['a code that is not a word', json(400, { errors: [{ code: TOKEN }] }), 'HTTP_400'],
  ] as const)('%s: closed, and in error_log without token or text', async (_name, fake, code) => {
    await bell();
    await run(fake);
    expect(await open()).toBe(0);
    const rows = await logged();
    expect(rows.map((r) => r.fingerprint)).toEqual([`job:push.dispatch:${code}`]);
    expect(JSON.stringify(rows)).not.toContain('secretsecret');
    expect(JSON.stringify(rows)).not.toContain('not allowed');
  });

  it('a dead token is no fault: deleted, nothing logged', async () => {
    await bell();
    await run(json(200, ticket('DeviceNotRegistered')));
    expect(await logged()).toEqual([]);
  });

  it.each([
    ['a 429', json(429, { errors: [{ code: 'TOO_MANY_REQUESTS' }] }), 'TOO_MANY_REQUESTS'],
    ['too many for one phone', json(200, ticket('MessageRateExceeded')), 'MessageRateExceeded'],
  ] as const)('%s is tried again in the next run, and logged', async (_name, fake, code) => {
    await bell();
    await run(fake);
    expect(await open()).toBe(1);
    expect((await logged()).map((r) => r.fingerprint)).toEqual([`job:push.dispatch:${code}`]);
    await run(json(200, { data: [{ status: 'ok' }] }));
    expect(await open()).toBe(0);
  });
});

describe('a slow or broken Expo (M22-11)', () => {
  /** Answers only when the call is given up, as fetch does with its signal. */
  const silent =
    (calls: { n: number }): Fake =>
    (_url, init) =>
      new Promise((_resolve, reject) => {
        calls.n += 1;
        init.signal?.addEventListener('abort', () => reject(init.signal?.reason));
      });

  it('the call has a time limit, and a push that may have arrived is not sent again', async () => {
    await bell();
    const calls = { n: 0 };
    await run(silent(calls), 50);
    expect(await open()).toBe(0);
    await run(silent(calls), 50);
    expect(calls.n).toBe(1);
    expect((await logged()).map((r) => r.fingerprint)).toEqual(['job:push.dispatch:TIMEOUT']);
  }, 5000);

  it.each([200, 201])('a broken body after a %i is not repeated', async (status) => {
    await bell();
    await run(
      answer(status, async () => {
        throw new SyntaxError('Unexpected end of JSON input');
      }),
    );
    expect(await open()).toBe(0);
    expect((await logged()).map((r) => r.fingerprint)).toEqual(['job:push.dispatch:BAD_ANSWER']);
  });

  it('an Expo nobody can reach is tried again', async () => {
    await bell();
    await run(async () => {
      throw new TypeError('fetch failed');
    });
    expect(await open()).toBe(1);
  });
});
