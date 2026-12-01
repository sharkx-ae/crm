import { createHmac, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { testEnv } from './env.ts';

// Fixtures are read as raw bytes and never re-serialised: the webhook signature is over the exact bytes.
const root = join(import.meta.dirname, '..', 'fixtures', 'whatsapp');
export const webhookFixture = (name: string): Buffer =>
  readFileSync(join(root, 'webhooks', `${name}.json`));
export const graphFixture = <T = unknown>(name: string): T =>
  JSON.parse(readFileSync(join(root, 'graph', `${name}.json`), 'utf8')) as T;
export const signatureVector = (): { secret: string; bodyFile: string; header: string } =>
  JSON.parse(readFileSync(join(root, 'signature-vector.json'), 'utf8'));

export const TEST_APP_SECRET = 'test-app-secret';
export const TEST_APP_ID = '1234567890';
export const TEST_VERIFY_TOKEN = 'test-verify-token-0123456789abcdef-test';
export const TEST_ENC_KEY = `t1:${Buffer.alloc(32, 3).toString('base64')}`;

/** The header Meta would send for these bytes. */
export const sign = (raw: Buffer | string, secret: string = TEST_APP_SECRET): string =>
  `sha256=${createHmac('sha256', secret).update(raw).digest('hex')}`;

/** An api env with Meta configured (the test app secret, verify token and a token key). */
export const metaTestEnv = (extra: Record<string, string> = {}) =>
  testEnv({
    META_APP_ID: TEST_APP_ID,
    META_APP_SECRET: TEST_APP_SECRET,
    META_WEBHOOK_VERIFY_TOKEN: TEST_VERIFY_TOKEN,
    TOKEN_ENC_KEY: TEST_ENC_KEY,
    ...extra,
  });

/** A body Meta never sent: different bytes every call, so no row from an earlier run collides. */
export const freshBody = (): Buffer =>
  Buffer.from(
    JSON.stringify({
      object: 'whatsapp_business_account',
      entry: [
        {
          id: '1',
          changes: [{ field: 'messages', value: { nonce: randomBytes(8).toString('hex') } }],
        },
      ],
    }),
  );

// ---- F3b fixtures ----------------------------------------------------------------------------------------------------
// Hand-built webhooks use fixed ids: business number 1 (WABA 1) and 2 (WABA 2), customers `97150000000<n>` (all valid UAE
// mobiles), and wamids that start with `wamid.F3B_`. A test retargets them so parallel tests never share a global key
// (`wa_numbers.phone_number_id`, `wa_messages.wa_message_id`).
export const WA_FIXTURE = {
  waba1: '100000000000001',
  waba2: '100000000000002',
  phoneNumberId1: '110000000000001',
  phoneNumberId2: '110000000000002',
  business1: '971500000100',
  business2: '971500000200',
  /** E.164 of customer n (1..9) in the fixtures. */
  customer: (n: number): string => `+97150000000${n}`,
} as const;

export type FixtureTargets = {
  /** Put between `wamid.F3B_` and the fixture's own id; the same nonce keeps related fixtures consistent. */
  nonce?: string;
  waba1?: string;
  waba2?: string;
  phoneNumberId1?: string;
  phoneNumberId2?: string;
};

/** A hand-built webhook as raw bytes (sign these), with the ids replaced by the targets. */
export function waFixture(name: string, t: FixtureTargets = {}): Buffer {
  let s = webhookFixture(name).toString('utf8');
  const swap = (from: string, to: string | undefined) => {
    if (to) s = s.replaceAll(from, to);
  };
  swap(WA_FIXTURE.waba1, t.waba1);
  swap(WA_FIXTURE.waba2, t.waba2);
  swap(WA_FIXTURE.phoneNumberId1, t.phoneNumberId1);
  swap(WA_FIXTURE.phoneNumberId2, t.phoneNumberId2);
  if (t.nonce) s = s.replaceAll('wamid.F3B_', `wamid.F3B_${t.nonce}_`);
  return Buffer.from(s, 'utf8');
}

export const waFixtureJson = <T = unknown>(name: string, t: FixtureTargets = {}): T =>
  JSON.parse(waFixture(name, t).toString('utf8')) as T;
