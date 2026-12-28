import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { rawClient, seedWorld, type World } from '../../../tests/helpers/db.ts';
import { registerPhone } from '../../../tests/helpers/push.ts';
import { getPool } from '../../db/index.ts';
import { MAX_DEVICES } from './devices.ts';

// M22-12: a limit of phones per person.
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
  await db.query('delete from device_tokens');
});

const tokensOf = async (userId: string) =>
  (
    await db.query<{ token: string }>('select token from device_tokens where user_id = $1', [
      userId,
    ])
  ).rows.map((r) => r.token);
const register = (userId: string, token: string, minute: number) =>
  registerPhone(userId, { token, platform: 'ios' }, new Date(Date.UTC(2026, 11, 1, 10, minute)));

describe('phones per person (M22-12)', () => {
  it('past the limit the phone that registered longest ago goes, not the newest and not a re-registered one', async () => {
    const phones = Array.from({ length: MAX_DEVICES + 1 }, tok) as string[];
    for (let i = 0; i < MAX_DEVICES; i++) await register(w.manager, phones[i] as string, i);
    await register(w.manager, phones[0] as string, 30); // the first one is still in use
    await register(w.manager, phones[MAX_DEVICES] as string, 31);
    expect((await tokensOf(w.manager)).sort()).toEqual(phones.filter((_, i) => i !== 1).sort());
  });

  it("another person's phones are not counted or removed", async () => {
    const theirs = tok();
    await register(w.clientA, theirs, 0);
    for (let i = 1; i <= MAX_DEVICES + 2; i++) await register(w.manager, tok(), i);
    expect(await tokensOf(w.clientA)).toEqual([theirs]);
    expect(await tokensOf(w.manager)).toHaveLength(MAX_DEVICES);
  });

  it('registrations at the same moment cannot go past the limit', async () => {
    for (let round = 0; round < 5; round++) {
      await db.query('delete from device_tokens');
      for (let i = 0; i < MAX_DEVICES - 1; i++) await register(w.manager, tok(), i);
      await Promise.all([register(w.manager, tok(), 40), register(w.manager, tok(), 41)]);
      expect(await tokensOf(w.manager)).toHaveLength(MAX_DEVICES);
    }
  });
});
