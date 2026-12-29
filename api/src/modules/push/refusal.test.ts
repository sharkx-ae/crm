import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { rawClient, seedWorld, type World } from '../../../tests/helpers/db.ts';
import { registerPhone } from '../../../tests/helpers/push.ts';
import { getPool } from '../../db/index.ts';
import { notify } from '../notifications/index.ts';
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
  await registerPhone(w.manager, { token: TOKEN, platform: 'ios' });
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

/** What fetch throws when no connection could be made. */
const noConnection = () =>
  new TypeError('fetch failed', {
    cause: Object.assign(new Error('connect'), { code: 'ECONNREFUSED' }),
  });

describe('more messages than fit in one request', () => {
  const SECOND = 'ExponentPushToken[second00000000000001]';
  type Sent = { to: string; data: { refId: string } };
  /** Answers one request after the other with `answers`, the last one for all that follow. */
  const inTurn = (sent: Sent[][], ...answers: ((n: number) => Fake)[]): Fake =>
    ((url: string, init: { body: string }) => {
      const messages = JSON.parse(init.body) as Sent[];
      sent.push(messages);
      const next = answers[Math.min(sent.length, answers.length) - 1] as (n: number) => Fake;
      return (next(messages.length) as (u: string, i: unknown) => Promise<unknown>)(url, init);
    }) as unknown as Fake;
  const allOk = (n: number) =>
    json(200, { data: Array.from({ length: n }, () => ({ status: 'ok' })) });
  const down = () =>
    (async () => {
      throw noConnection();
    }) as unknown as Fake;
  const bells = async (n: number) => {
    for (let i = 0; i < n; i++) await bell();
  };

  it.each([
    ['too many', () => json(429, {})],
    ['no connection', down],
  ])(
    '%s after the first request: the job stops asking, and the next run sends only the rest',
    async (_n, bad) => {
      await registerPhone(w.manager, { token: SECOND, platform: 'ios' });
      await bells(150); // 300 messages: three requests
      const first: Sent[][] = [];
      await run(inTurn(first, allOk, bad));
      expect(first.map((c) => c.length)).toEqual([100, 100]); // the last 100 are not tried in this run
      expect(await open()).toBe(100);
      const second: Sent[][] = [];
      await run(inTurn(second, allOk));
      const got = [...(first[0] ?? []), ...second.flat()].map((m) => `${m.data.refId} ${m.to}`);
      expect(got).toHaveLength(300);
      expect(new Set(got).size).toBe(300);
      expect((await logged()).map((r) => r.message)).toEqual([
        expect.stringContaining('(messages: 200)'),
      ]);
    },
    20_000,
  );

  it('a phone that may have the push does not get it again because another phone surely has not', async () => {
    // One message, then fifty rows with two phones each: the last row has a phone in each of the two requests.
    await registerPhone(w.manager, { token: SECOND, platform: 'ios' });
    await registerPhone(w.clientA, {
      token: 'ExponentPushToken[other000000000000001]',
      platform: 'ios',
    });
    await notify({
      projectId: w.a.projectId,
      userIds: [w.clientA],
      kind: 'new_lead',
      refId: randomUUID(),
    });
    await bells(50);
    const sent: Sent[][] = [];
    const gone = () =>
      (async () => {
        throw new TypeError('fetch failed', { cause: { code: 'ECONNRESET' } });
      }) as unknown as Fake;
    await run(inTurn(sent, gone));
    expect(sent[0]).toHaveLength(100);
    expect(await open()).toBe(0); // the last row too, or its first phone could get it twice
  }, 20_000);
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
      throw noConnection();
    });
    expect(await open()).toBe(1);
  });

  it.each([
    [
      'a line that falls away before the answer',
      async () => {
        throw new TypeError('fetch failed', {
          cause: Object.assign(new Error('other side closed'), { code: 'UND_ERR_SOCKET' }),
        });
      },
      'NO_ANSWER',
    ],
    ['a 504 from something in between', json(504, {}), 'HTTP_504'],
    ['a 200 without a ticket for it', json(200, { data: [] }), 'BAD_ANSWER'],
  ] as const)('%s: Expo may have the push, so it is not sent again', async (_name, fake, code) => {
    await bell();
    await run(fake as Fake);
    expect(await open()).toBe(0);
    expect((await logged()).map((r) => r.fingerprint)).toEqual([`job:push.dispatch:${code}`]);
  });
});
