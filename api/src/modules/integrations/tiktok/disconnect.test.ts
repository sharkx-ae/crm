import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { rawClient, seedWorld, type World } from '../../../../tests/helpers/db.ts';
import { superSession } from '../../../../tests/helpers/polled-world.ts';
import { TEST_ENC_KEY } from '../../../../tests/helpers/whatsapp.ts';
import { getPool } from '../../../db/index.ts';
import { parseKeyring } from '../../../lib/crypto/index.ts';
import { withSystem } from '../../../lib/tenant/index.ts';
import { makeWebhookProcess } from '../../../worker/jobs/webhook-process.ts';
import { leadForms, leads } from '../../leads/schema.ts';
import { webhookEvents } from '../../webhooks/schema.ts';
import type { ConnectConfig } from '../connect/config.ts';
import { ensureIntegration, putToken } from '../connect/store.ts';
import { integrations, integrationTokens } from '../hub/schema.ts';
import { disconnect } from '../hub/service.ts';
import { PATHS, setTiktokFetch } from './api.ts';
import { tiktokProcessEvent } from './process.ts';
import { OAUTH_REF, sealSecret, tiktokFormId } from './service.ts';
import { acceptTiktokWebhook, signTiktokBody } from './webhook.ts';

// R4: TikTok disconnect cancels the LEAD subscription for this advertiser, then revokes the token best-effort.
// A get or unsubscribe failure leaves the secret and the forms. A later delivery is stored and closed unrouted.
const ADV = '7291000000000000001';
const OTHER = '7291000000000000002';
const FORM = '7292000000000000001';
const ACCESS = 'TTFIXTUREdisconnect-access-token';
const SECRET = 'tiktok-secret-for-disconnect-tests';
const CALLBACK = 'http://localhost:4000/webhooks/tiktok';
const LAST = new Date('2026-06-01T00:00:00.000Z');

const raw = rawClient();
let w: World;
const warnings: string[] = [];
const log = {
  warn: (o: Record<string, unknown>, m: string) => void warnings.push(JSON.stringify([o, m])),
};
const cfg: ConnectConfig = {
  meta: null,
  google: null,
  tiktok: { appId: '7000000000000', appSecret: SECRET },
  ring: parseKeyring(TEST_ENC_KEY),
  stateSecret: 'test-internal-token-0123456789abcdef-test',
  apiUrl: 'http://localhost:4000',
  appUrl: 'http://localhost:3000',
};
const project = () => w.a.projectId;
const session = () => superSession(w);

type Hit = { method: string; path: string; url: string; body: string };
const seen: Hit[] = [];

const ok = (data: unknown) =>
  new Response(JSON.stringify({ code: 0, message: 'OK', data, request_id: 'r' }), { status: 200 });

function stub(get: (page: number) => Response, revokeStatus = 200) {
  seen.length = 0;
  setTiktokFetch(async (url, init) => {
    const path = new URL(url).pathname.replace('/open_api/v1.3/', '');
    const method = init.method ?? 'GET';
    const body = typeof init.body === 'string' ? init.body : '';
    seen.push({ method, path, url, body });
    if (path === PATHS.subscriptions)
      return get(Number(new URL(url).searchParams.get('page') ?? '1'));
    if (path === PATHS.unsubscribe) return ok({ subscription_id: 'sub-ours' });
    if (path === PATHS.revoke) return new Response('', { status: revokeStatus });
    return new Response('{}', { status: 404 });
  });
}

const pages = () =>
  ok({
    subscriptions: [
      {
        subscription_id: 'sub-other',
        callback_url: CALLBACK,
        subscription_detail: { advertiser_id: OTHER },
      },
    ],
    page_info: { page: 1, page_size: 1000, total_number: 3, total_page: 2 },
  });

const ours = () =>
  ok({
    subscriptions: [
      {
        subscription_id: 'sub-ours',
        callback_url: CALLBACK,
        subscription_detail: { advertiser_id: ADV },
      },
      {
        subscription_id: 'sub-foreign-url',
        callback_url: 'https://other.example/hook',
        subscription_detail: { advertiser_id: ADV },
      },
    ],
    page_info: { page: 2, page_size: 1000, total_number: 3, total_page: 2 },
  });

beforeAll(async () => {
  await raw.connect();
  w = await seedWorld();
  await raw.query(`delete from integrations where platform = 'tiktok' and project_id in ($1, $2)`, [
    w.a.projectId,
    w.b.projectId,
  ]);
  await raw.query(`delete from lead_forms where external_form_id = $1`, [tiktokFormId(FORM)]);
});
beforeEach(() => {
  warnings.length = 0;
  stub((page) => (page === 1 ? pages() : ours()));
});
afterAll(async () => {
  setTiktokFetch(undefined);
  await raw.end();
  await getPool().end();
});

async function connectTiktok(advertiserId: string | null) {
  await withSystem(project(), async (tx) => {
    const integration = await ensureIntegration(tx, project(), 'tiktok', 'fixture');
    await putToken(tx, cfg.ring as NonNullable<ConnectConfig['ring']>, {
      projectId: project(),
      integrationId: integration.id,
      accountRef: OAUTH_REF,
      value: sealSecret({
        token: ACCESS,
        advertiserId,
        name: advertiserId ? 'Ads' : null,
        ids: advertiserId ? [advertiserId] : [],
      }),
      expiresAt: null,
    });
    await tx.delete(leadForms).where(eq(leadForms.externalFormId, tiktokFormId(FORM)));
    if (advertiserId) {
      await tx.insert(leadForms).values({
        projectId: project(),
        integrationId: integration.id,
        externalFormId: tiktokFormId(FORM),
        name: 'Instant form',
        mapping: {},
      });
    }
    await tx
      .update(integrations)
      .set({
        status: 'connected',
        accountLabel: 'ads@example.test',
        note: 'webhook_off',
        lastDataAt: LAST,
        updatedAt: new Date(),
      })
      .where(eq(integrations.id, integration.id));
  });
}

describe('TikTok disconnect', () => {
  it('cancels only this advertiser subscription on our callback, then revokes', async () => {
    await connectTiktok(ADV);
    const before = await counts();
    const out = await disconnect(session(), project(), 'tiktok', cfg, log);
    expect(out).toEqual({ ok: true, pages: 0, forms: 1 });

    const gets = seen.filter((s) => s.path === PATHS.subscriptions);
    expect(gets.map((s) => new URL(s.url).searchParams.get('page'))).toEqual(['1', '2']);
    expect(new URL(gets[0]?.url ?? '').searchParams.get('subscribe_entity')).toBe('LEAD');
    const cancelled = seen.filter((s) => s.path === PATHS.unsubscribe);
    expect(cancelled).toHaveLength(1);
    expect(cancelled[0]?.body).toContain('sub-ours');
    expect(cancelled[0]?.body).not.toContain(ACCESS);
    expect(seen.some((s) => s.path === PATHS.revoke && s.body.includes(ACCESS))).toBe(true);

    const row = await tiktokRow();
    expect(row?.status).toBe('not_connected');
    expect(row?.accountLabel).toBeNull();
    expect(row?.note).toBeNull();
    expect(row?.lastDataAt?.toISOString()).toBe(LAST.toISOString());
    expect(row?.tokens).toBe(0);
    expect(row?.forms).toBe(0);
    expect(await counts()).toEqual(before);

    const audit = await raw.query<{ meta: string }>(
      `select meta::text as meta from audit_log where project_id = $1 and action = 'integration.disconnected' and meta->>'platform' = 'tiktok' order by at desc limit 1`,
      [project()],
    );
    const meta = audit.rows[0]?.meta ?? '';
    expect(meta).not.toContain(ACCESS);
    expect(meta).not.toContain(SECRET);
    expect(warnings.join('\n')).not.toContain(ACCESS);
  });

  it('leaves the secret and the forms when listing subscriptions fails, and does not revoke', async () => {
    await connectTiktok(ADV);
    setTiktokFetch(async () => new Response('', { status: 503 }));
    await expect(disconnect(session(), project(), 'tiktok', cfg, log)).rejects.toMatchObject({
      code: 'INTEGRATION_ERROR',
      details: { reason: 'tiktok_unavailable' },
    });
    const row = await tiktokRow();
    expect(row?.status).toBe('connected');
    expect(row?.tokens).toBe(1);
    expect(row?.forms).toBe(1);
    expect(warnings.join('\n')).toContain('tiktok_unavailable');
    expect(warnings.join('\n')).not.toContain(ACCESS);
  });

  it('disconnects when no subscription matches, warns on a failed revoke, and a second call is ok', async () => {
    await connectTiktok(ADV);
    stub(
      () =>
        ok({
          subscriptions: [],
          page_info: { page: 1, page_size: 1000, total_number: 0, total_page: 1 },
        }),
      500,
    );
    const before = await auditCount();
    const out = await disconnect(session(), project(), 'tiktok', cfg, log);
    expect(out.forms).toBe(1);
    expect(seen.some((s) => s.path === PATHS.unsubscribe)).toBe(false);
    expect(seen.some((s) => s.path === PATHS.revoke)).toBe(true);
    expect((await tiktokRow())?.status).toBe('not_connected');
    expect(warnings.join('\n')).toContain('revoke_failed');
    expect(warnings.join('\n')).not.toContain(ACCESS);

    seen.length = 0;
    const again = await disconnect(session(), project(), 'tiktok', cfg, log);
    expect(again).toEqual({ ok: true, pages: 0, forms: 0 });
    expect(seen).toEqual([]);
    expect(await auditCount()).toBe(before + 2);
  });

  it('skips unsubscribe when no advertiser was chosen, and still revokes', async () => {
    await connectTiktok(null);
    const out = await disconnect(session(), project(), 'tiktok', cfg, log);
    expect(out).toEqual({ ok: true, pages: 0, forms: 0 });
    expect(seen.some((s) => s.path === PATHS.subscriptions)).toBe(false);
    expect(seen.some((s) => s.path === PATHS.revoke)).toBe(true);
    expect((await tiktokRow())?.status).toBe('not_connected');
  });

  it('a project with nothing connected writes one audit row and calls TikTok nothing', async () => {
    seen.length = 0;
    const before = await auditCount(w.b.projectId);
    const out = await disconnect(session(), w.b.projectId, 'tiktok', cfg, log);
    expect(out).toEqual({ ok: true, pages: 0, forms: 0 });
    expect(seen).toEqual([]);
    expect(await auditCount(w.b.projectId)).toBe(before + 1);
  });

  it('stores a later delivery and closes it unrouted, and does not replay it after the form returns', async () => {
    await connectTiktok(ADV);
    await disconnect(session(), project(), 'tiktok', cfg, log);
    const app = cfg.tiktok;
    if (!app) throw new Error('tiktok app missing');
    const rawBody = Buffer.from(JSON.stringify({ entry: [{ id: 'LEAD-DISC-1', page_id: FORM }] }));
    const stored = await acceptTiktokWebhook(rawBody, signTiktokBody(SECRET, rawBody), app);
    expect(stored).not.toBeNull();
    const run = makeWebhookProcess(
      new Map([
        [
          'tiktok',
          (e: Parameters<typeof tiktokProcessEvent>[0]) => tiktokProcessEvent(e, cfg, log),
        ],
      ]),
    );
    await run({ webhookEventId: stored?.id as string }, { id: 'j', retryCount: 0 });
    const closed = await withSystem(null, async (tx) => {
      const [row] = await tx
        .select()
        .from(webhookEvents)
        .where(eq(webhookEvents.id, stored?.id as string));
      return row;
    });
    expect(closed?.error).toBe('unrouted:1');
    expect(closed?.processedAt).not.toBeNull();
    expect(await leadsOf('LEAD-DISC-1')).toHaveLength(0);

    await withSystem(project(), async (tx) => {
      const integration = await ensureIntegration(tx, project(), 'tiktok', 'fixture');
      await tx.insert(leadForms).values({
        projectId: project(),
        integrationId: integration.id,
        externalFormId: tiktokFormId(FORM),
        name: 'Instant form',
        mapping: {},
      });
    });
    await run({ webhookEventId: stored?.id as string }, { id: 'j', retryCount: 0 });
    expect(await leadsOf('LEAD-DISC-1')).toHaveLength(0);
  });
});

async function counts() {
  const leadRows = await withSystem(project(), (tx) =>
    tx.select({ id: leads.id }).from(leads).where(eq(leads.projectId, project())),
  );
  const contact = await raw.query<{ n: number }>(
    `select count(*)::int as n from contacts where project_id = $1`,
    [project()],
  );
  return { leads: leadRows.length, contacts: contact.rows[0]?.n ?? 0 };
}

async function auditCount(projectId = project()) {
  const res = await raw.query(
    `select 1 from audit_log where project_id = $1 and action = 'integration.disconnected' and meta->>'platform' = 'tiktok'`,
    [projectId],
  );
  return res.rowCount ?? 0;
}

async function tiktokRow() {
  return withSystem(project(), async (tx) => {
    const [hit] = await tx
      .select()
      .from(integrations)
      .where(and(eq(integrations.projectId, project()), eq(integrations.platform, 'tiktok')));
    if (!hit) return null;
    const tokens = await tx
      .select({ id: integrationTokens.id })
      .from(integrationTokens)
      .where(eq(integrationTokens.integrationId, hit.id));
    const forms = await tx
      .select({ id: leadForms.id })
      .from(leadForms)
      .where(eq(leadForms.integrationId, hit.id));
    return {
      status: hit.status,
      accountLabel: hit.accountLabel,
      note: hit.note,
      lastDataAt: hit.lastDataAt,
      tokens: tokens.length,
      forms: forms.length,
    };
  });
}

async function leadsOf(externalId: string) {
  return withSystem(project(), (tx) =>
    tx
      .select({ id: leads.id })
      .from(leads)
      .where(and(eq(leads.projectId, project()), eq(leads.externalId, externalId))),
  );
}
