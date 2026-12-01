import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { dm, fakeFetch, oauth } from '../../../../tests/fixtures/google-dm/responses.ts';
import { rawClient } from '../../../../tests/helpers/db.ts';
import { getPool } from '../../../db/index.ts';
import { type Keyring, parseKeyring } from '../../../lib/crypto/index.ts';
import { withSystem } from '../../../lib/tenant/index.ts';
import { ensureIntegration, putToken } from '../../integrations/connect/store.ts';
import { setGoogleFetch } from '../../integrations/google/oauth.ts';
import { sendConversion } from '../send.ts';
import {
  buildGoogleEvent,
  classifyGoogle,
  DataManagerError,
  hashedIdentifiers,
  setDataManagerFetch,
} from './data-manager.ts';

// F11b: the Google Data Manager sender against hand-built answers. Every id, token, phone and email is fake.

const db = rawClient();
const ring: Keyring = parseKeyring(`k1:${Buffer.alloc(32, 7).toString('base64')}`);
const REFRESH = '1//FAKE-refresh-token-0123456789';
const PHONE = '+971500000061';
const EMAIL = 'fake.google@example.test';
const GCLID = 'Cj0KCQiAFAKEgclid_0123456789';
const deps = (o: { retryCount?: number } = {}) => ({
  capi: { graphVersion: 'v27.0' },
  google: { clientId: 'fake-client-id', clientSecret: 'fake-client-secret' },
  ring,
  retryCount: 0,
  now: () => new Date('2026-11-02T10:00:00Z'),
  ...o,
});

beforeAll(() => db.connect());
afterEach(() => {
  setGoogleFetch(undefined);
  setDataManagerFetch(undefined);
  vi.restoreAllMocks();
});
afterAll(async () => {
  await db.end();
  await getPool().end();
});

describe('hashing vectors (Google guide examples)', () => {
  it('hashes the email (trim, lowercase) and the phone (E.164 with +) to the guide values', () => {
    const [email, phone] = hashedIdentifiers({
      email: ' john.smith@EXAMPLE.COM ',
      phoneE164: '+1 (800) 555-0199',
      gclid: null,
    });
    // The guide prints these digests in upper-case hex.
    expect((email as { emailAddress: string }).emailAddress.toUpperCase()).toBe(
      '8E621E3D0368631D263D07A351FA8D34FBA0D17C15FBCDEC11A5F58008D022A0',
    );
    expect((phone as { phoneNumber: string }).phoneNumber.toUpperCase()).toBe(
      '78724165620B8A76386CAB242569EBC85DD2346F3F5AE88DC13BB57E31020B90',
    );
  });
  it('builds nothing when there is no gclid, email or phone, and drops a malformed gclid', () => {
    const at = new Date('2026-11-01T10:00:00.789Z');
    const id = randomUUID();
    expect(
      buildGoogleEvent({
        eventId: id,
        changedAt: at,
        identity: { email: null, phoneE164: null, gclid: null },
      }),
    ).toBeNull();
    expect(
      buildGoogleEvent({
        eventId: id,
        changedAt: at,
        identity: { email: 'no-at-sign', phoneE164: '12', gclid: 'bad gclid!' },
      }),
    ).toBeNull();
    const ev = buildGoogleEvent({
      eventId: id,
      changedAt: at,
      identity: { email: null, phoneE164: null, gclid: GCLID },
    });
    expect(ev).toEqual({
      eventTimestamp: '2026-11-01T10:00:00Z',
      transactionId: id,
      eventSource: 'OTHER',
      adIdentifiers: { gclid: GCLID },
    });
  });
});

describe('classification', () => {
  it.each([
    [
      new DataManagerError('rejected', { status: 400, grpc: 'INVALID_ARGUMENT' }),
      false,
      'http_400_INVALID_ARGUMENT',
    ],
    [
      new DataManagerError('rejected', { status: 400, conversionAction: true }),
      false,
      'conversion_action_missing',
    ],
    [
      new DataManagerError('rejected', { status: 401, grpc: 'UNAUTHENTICATED' }),
      false,
      'http_401_UNAUTHENTICATED',
    ],
    [
      new DataManagerError('rejected', { status: 403, grpc: 'PERMISSION_DENIED' }),
      false,
      'http_403_PERMISSION_DENIED',
    ],
    [new DataManagerError('unavailable', { status: 429 }), true, 'http_429'],
    [new DataManagerError('unavailable', { status: 503 }), true, 'http_503'],
    [new DataManagerError('unavailable'), true, 'network'],
    [new Error('anything else'), true, 'unexpected'],
  ])('%#', (err, retry, code) => {
    expect(classifyGoogle(err)).toEqual({ retry, code });
  });
});

type Case = { projectId: string; leadId: string; eventId: string };

async function makeCase(
  o: {
    gclid?: string | null;
    phone?: string | null;
    email?: string | null;
    mapping?: { enabled?: boolean; googleEvent: string | null } | null;
    account?: 'ok' | 'not_connected' | 'no_customer' | 'none';
    state?: 'pending' | 'retrying';
  } = {},
): Promise<Case> {
  const projectId = randomUUID();
  await db.query('insert into projects (id, name) values ($1, $2)', [
    projectId,
    `F11b ${projectId}`,
  ]);
  const gclid = o.gclid === undefined ? GCLID : o.gclid;
  const contact = await db.query(
    'insert into contacts (project_id, name, phone_e164, email) values ($1,$2,$3,$4) returning id',
    [
      projectId,
      'Fake Google Person',
      o.phone === undefined ? PHONE : o.phone,
      o.email === undefined ? EMAIL : o.email,
    ],
  );
  const lead = await db.query(
    "insert into leads (project_id, contact_id, source, attribution, status, status_seq) values ($1,$2,'google',$3,'mql',1) returning id",
    [projectId, contact.rows[0].id, JSON.stringify(gclid ? { gclid } : {})],
  );
  const mapping = o.mapping === undefined ? { googleEvent: '111222333' } : o.mapping;
  if (mapping) {
    await db.query(
      "insert into conversion_mappings (project_id, status, meta_event, google_event, enabled) values ($1,'mql','Lead',$2,$3)",
      [projectId, mapping.googleEvent, mapping.enabled ?? true],
    );
  }
  const ev = await db.query(
    "insert into conversion_events (project_id, lead_id, status, status_seq, platform, state, created_at) values ($1,$2,'mql',1,'google',$3,'2026-11-01T10:00:00Z') returning id",
    [projectId, lead.rows[0].id, o.state ?? 'pending'],
  );
  const account = o.account ?? 'ok';
  if (account !== 'none') {
    const integrationId = await withSystem(projectId, async (tx) => {
      const row = await ensureIntegration(tx, projectId, 'google', 'fixture');
      await putToken(tx, ring, {
        projectId,
        integrationId: row.id,
        accountRef: 'oauth',
        value: REFRESH,
        expiresAt: null,
      });
      return row.id;
    });
    await db.query('update integrations set status = $2, account_label = $3 where id = $1', [
      integrationId,
      account === 'not_connected' ? 'not_connected' : 'connected',
      account === 'no_customer' ? 'admin@example.test' : 'admin@example.test · 123-456-7890',
    ]);
  }
  return { projectId, leadId: lead.rows[0].id, eventId: ev.rows[0].id };
}

/** The one event of the first ingest request. */
const firstEvent = (calls: { body: unknown }[]) =>
  ((calls[0]?.body ?? {}) as { events?: Record<string, any>[] }).events?.[0] ?? {};
const rowOf = async (id: string) =>
  (await db.query('select state, attempts, last_error from conversion_events where id = $1', [id]))
    .rows[0] as { state: string; attempts: number; last_error: string | null };
const send = (c: Case, d = deps()) =>
  sendConversion({ conversionEventId: c.eventId, projectId: c.projectId }, d);
const stub = (
  ingest: Parameters<typeof fakeFetch>[0],
  token: Parameters<typeof fakeFetch>[0] = [oauth.ok],
) => {
  const ing = fakeFetch(ingest);
  const tok = fakeFetch(token);
  setDataManagerFetch(ing.fetch);
  setGoogleFetch(tok.fetch);
  return { ing, tok };
};

describe('a pending google row', () => {
  it('becomes exactly one ingest with the documented payload, using a fresh access token', async () => {
    const c = await makeCase();
    const { ing, tok } = stub([dm.success]);
    expect((await send(c)).result).toBe('sent');
    expect(tok.calls).toHaveLength(1);
    expect(String(tok.calls[0]?.body)).toContain('grant_type=refresh_token');
    expect(ing.calls).toHaveLength(1);
    const call = ing.calls[0];
    expect(call?.url).toBe('https://datamanager.googleapis.com/v1/events:ingest');
    expect(call?.headers.authorization).toBe('Bearer ya29.FAKE-access-token-0123456789'); // never the refresh token
    const body = call?.body as Record<string, any>;
    expect(body.destinations).toEqual([
      {
        operatingAccount: { accountType: 'GOOGLE_ADS', accountId: '1234567890' },
        productDestinationId: '111222333',
      },
    ]);
    expect(body.encoding).toBe('HEX');
    expect(body.validateOnly).toBe(false);
    expect(body.events).toHaveLength(1);
    expect(body.events[0]).toMatchObject({
      eventTimestamp: '2026-11-01T10:00:00Z', // the status change, not the send time
      transactionId: c.eventId,
      adIdentifiers: { gclid: GCLID },
    });
    expect(body.events[0].userData.userIdentifiers).toHaveLength(2);
    const text = JSON.stringify(call);
    for (const secret of [PHONE, EMAIL, REFRESH, 'Fake Google Person'])
      expect(text).not.toContain(secret);
    expect(await rowOf(c.eventId)).toMatchObject({ state: 'sent', attempts: 1, last_error: null });
  });

  it('is sent once when the job is replayed', async () => {
    const c = await makeCase();
    const { ing } = stub([dm.success]);
    await send(c);
    expect((await send(c)).result).toBe('final');
    expect(ing.calls).toHaveLength(1);
  });

  it('sends with only a gclid, or only an email', async () => {
    const onlyGclid = await makeCase({ phone: null, email: null });
    const a = stub([dm.success]);
    expect((await send(onlyGclid)).result).toBe('sent');
    expect(firstEvent(a.ing.calls).userData).toBeUndefined();

    const onlyEmail = await makeCase({ gclid: null, phone: null });
    const b = stub([dm.success]);
    expect((await send(onlyEmail)).result).toBe('sent');
    const ev = firstEvent(b.ing.calls);
    expect(ev.adIdentifiers).toBeUndefined();
    expect(ev.userData.userIdentifiers).toHaveLength(1);
  });
});

describe('skips are final and call nothing', () => {
  it.each([
    ['no gclid, email or phone', { gclid: null, phone: null, email: null }, 'no identifier'],
    [
      'mapping switched off',
      { mapping: { enabled: false, googleEvent: '111222333' } },
      'mapping disabled',
    ],
    ['no conversion action for Google', { mapping: { googleEvent: null } }, 'mapping disabled'],
    [
      'a conversion action that is not an id',
      { mapping: { googleEvent: 'lead_qualified' } },
      'no conversion action',
    ],
    ['no mapping row', { mapping: null }, 'mapping disabled'],
    ['google not connected', { account: 'not_connected' as const }, 'no google account'],
    ['no Ads customer id typed yet', { account: 'no_customer' as const }, 'no google account'],
    ['no google integration', { account: 'none' as const }, 'no google account'],
  ])('%s', async (_n, o, reason) => {
    const c = await makeCase(o as never);
    const { ing, tok } = stub([dm.success]);
    expect(await send(c)).toMatchObject({ result: 'skipped', reason });
    expect(ing.calls).toHaveLength(0);
    expect(tok.calls).toHaveLength(0);
    expect(await rowOf(c.eventId)).toMatchObject({ state: 'skipped', last_error: reason });
    expect((await send(c)).result).toBe('final');
  });

  it("another client's Google connection is never used (cross-tenant)", async () => {
    const a = await makeCase();
    const b = await makeCase({ account: 'none' });
    const { ing } = stub([dm.success]);
    expect((await send(b)).result).toBe('skipped');
    expect(ing.calls).toHaveLength(0);
    expect((await send(a)).result).toBe('sent');
    expect(ing.calls).toHaveLength(1);
  });

  it('a toggle switched off while the row is retrying skips it', async () => {
    const c = await makeCase({ state: 'retrying' });
    await db.query('update conversion_mappings set enabled = false where project_id = $1', [
      c.projectId,
    ]);
    const { ing } = stub([dm.success]);
    expect((await send(c)).result).toBe('skipped');
    expect(ing.calls).toHaveLength(0);
  });
});

describe('answers', () => {
  const run = async (
    ingest: Parameters<typeof fakeFetch>[0],
    token?: Parameters<typeof fakeFetch>[0],
  ) => {
    const c = await makeCase();
    stub(ingest, token);
    const out = await send(c).catch((e) => ({ result: 'threw' as const, e }));
    return { out, row: await rowOf(c.eventId) };
  };
  it.each([
    ['400', dm.badArgument, 'failed', 'http_400_INVALID_ARGUMENT'],
    ['a missing conversion action', dm.noConversionAction, 'failed', 'conversion_action_missing'],
    ['401', dm.unauthenticated, 'failed', 'http_401_UNAUTHENTICATED'],
    ['403', dm.forbidden, 'failed', 'http_403_PERMISSION_DENIED'],
    ['429', dm.tooMany, 'retrying', 'http_429'],
    ['500', dm.serverError, 'retrying', 'http_500'],
    ['503', dm.unavailable, 'retrying', 'http_503'],
    ['timeout', dm.timeout, 'retrying', 'network'],
    ['network', dm.network, 'retrying', 'network'],
    ['a 200 without a request id', dm.noRequestId, 'retrying', 'http_200'],
  ])('%s → %s', async (_n, answer, state, code) => {
    const { row } = await run([answer]);
    expect(row).toMatchObject({ state, last_error: code, attempts: 1 });
  });

  it('a revoked grant fails without a retry; the token endpoint down retries', async () => {
    const revoked = await run([dm.success], [oauth.revoked]);
    expect(revoked.row).toMatchObject({ state: 'failed', last_error: 'google_revoked' });
    const down = await run([dm.success], [oauth.down]);
    expect(down.row).toMatchObject({ state: 'retrying', last_error: 'network' });
  });

  it('a retry after a 5xx sends the same transaction id', async () => {
    const c = await makeCase();
    const { ing } = stub([dm.serverError, dm.success]);
    await send(c).catch(() => undefined);
    await send(c);
    const ids = ing.calls.map((x) => (x.body as any).events[0].transactionId);
    expect(ids).toEqual([c.eventId, c.eventId]);
    expect((await rowOf(c.eventId)).state).toBe('sent');
  });
});
