import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { rawClient, seedWorld, type World } from '../../../../tests/helpers/db.ts';
import { superSession } from '../../../../tests/helpers/polled-world.ts';
import { TEST_ENC_KEY } from '../../../../tests/helpers/whatsapp.ts';
import { getPool } from '../../../db/index.ts';
import { parseKeyring } from '../../../lib/crypto/index.ts';
import { withSystem } from '../../../lib/tenant/index.ts';
import { leadForms, leads } from '../../leads/schema.ts';
import type { ConnectConfig } from '../connect/config.ts';
import { ensureIntegration, putToken } from '../connect/store.ts';
import { integrations, integrationTokens } from '../hub/schema.ts';
import { disconnect } from '../hub/service.ts';
import { setGoogleFetch } from './oauth.ts';
import { acceptGoogleWebhook, KEY_REF, keyRowId, OAUTH_REF } from './service.ts';

// R4: Google disconnect revokes the refresh token best-effort, drops the webhook key, and leaves leads in place.
// A later post that still carries the old key is refused. A second call is ok.
const REFRESH = 'google-refresh-token-for-disconnect-test';
const KEY = 'google-webhook-key-for-disconnect-test';
const LAST = new Date('2026-06-01T00:00:00.000Z');

const raw = rawClient();
let w: World;
const warnings: string[] = [];
const log = {
  warn: (o: Record<string, unknown>, m: string) => void warnings.push(JSON.stringify([o, m])),
};
const ring = parseKeyring(TEST_ENC_KEY);
const cfg: ConnectConfig = {
  meta: null,
  google: { clientId: 'google-client-id.apps.test', clientSecret: 'google-client-secret-test' },
  ring,
  stateSecret: 'test-internal-token-0123456789abcdef-test',
  apiUrl: 'http://localhost:4000',
  appUrl: 'http://localhost:3000',
};
const project = () => w.a.projectId;
const session = () => superSession(w);
const seen: { method: string; url: string; body: string }[] = [];

beforeAll(async () => {
  await raw.connect();
  w = await seedWorld();
  await raw.query(`delete from integrations where platform = 'google' and project_id in ($1, $2)`, [
    w.a.projectId,
    w.b.projectId,
  ]);
});
beforeEach(() => {
  warnings.length = 0;
  seen.length = 0;
  setGoogleFetch(async (url, init) => {
    seen.push({
      method: init.method ?? 'GET',
      url,
      body: typeof init.body === 'string' ? init.body : '',
    });
    return new Response('', { status: 200 });
  });
});
afterAll(async () => {
  setGoogleFetch(undefined);
  await raw.end();
  await getPool().end();
});

async function connectGoogle(opts?: { refresh?: boolean }) {
  const withRefresh = opts?.refresh !== false;
  await withSystem(project(), async (tx) => {
    const integration = await ensureIntegration(tx, project(), 'google', 'fixture');
    if (withRefresh) {
      await putToken(tx, ring, {
        projectId: project(),
        integrationId: integration.id,
        accountRef: OAUTH_REF,
        value: REFRESH,
        expiresAt: null,
      });
    } else {
      await tx
        .delete(integrationTokens)
        .where(
          and(
            eq(integrationTokens.integrationId, integration.id),
            eq(integrationTokens.accountRef, OAUTH_REF),
          ),
        );
    }
    await putToken(tx, ring, {
      projectId: project(),
      integrationId: integration.id,
      accountRef: KEY_REF,
      value: KEY,
      expiresAt: null,
    });
    await tx.delete(leadForms).where(eq(leadForms.externalFormId, keyRowId(KEY)));
    await tx.insert(leadForms).values({
      projectId: project(),
      integrationId: integration.id,
      externalFormId: keyRowId(KEY),
      name: 'Webhook key',
      mapping: {},
    });
    await tx
      .update(integrations)
      .set({
        status: 'connected',
        accountLabel: 'ads@example.test',
        note: 'google_note',
        lastDataAt: LAST,
        updatedAt: new Date(),
      })
      .where(eq(integrations.id, integration.id));
  });
}

const post = (key: string) =>
  Buffer.from(JSON.stringify({ google_key: key, lead_id: 'g-after', form_id: '9100000001' }));

describe('Google disconnect', () => {
  it('revokes the refresh token, drops the key, and refuses a later post with the old key', async () => {
    await connectGoogle();
    const before = await counts();
    expect(await acceptGoogleWebhook(post(KEY))).not.toBeNull();

    const out = await disconnect(session(), project(), 'google', cfg, log);
    expect(out).toEqual({ ok: true, pages: 0, forms: 1 });
    expect(seen).toEqual([
      expect.objectContaining({ method: 'POST', url: 'https://oauth2.googleapis.com/revoke' }),
    ]);
    expect(seen[0]?.body).toContain('token=');
    expect(seen[0]?.body).not.toContain(KEY);

    const row = await googleRow();
    expect(row?.status).toBe('not_connected');
    expect(row?.accountLabel).toBeNull();
    expect(row?.note).toBeNull();
    expect(row?.lastDataAt?.toISOString()).toBe(LAST.toISOString());
    expect(row?.tokens).toBe(0);
    expect(row?.forms).toBe(0);
    expect(await acceptGoogleWebhook(post(KEY))).toBeNull();
    expect(await counts()).toEqual(before);

    const audit = await raw.query<{ meta: string }>(
      `select meta::text as meta from audit_log where project_id = $1 and action = 'integration.disconnected' and meta->>'platform' = 'google' order by at desc limit 1`,
      [project()],
    );
    const meta = audit.rows[0]?.meta ?? '';
    expect(meta).not.toContain(REFRESH);
    expect(meta).not.toContain(KEY);
    expect(warnings.join('\n')).not.toContain(REFRESH);
  });

  it('still disconnects when Google refuses the revoke, and a second call is ok', async () => {
    await connectGoogle();
    setGoogleFetch(async () => new Response('', { status: 500 }));
    const before = await auditCount();
    const out = await disconnect(session(), project(), 'google', cfg, log);
    expect(out).toEqual({ ok: true, pages: 0, forms: 1 });
    const row = await googleRow();
    expect(row?.status).toBe('not_connected');
    expect(row?.forms).toBe(0);
    expect(await acceptGoogleWebhook(post(KEY))).toBeNull();
    const warning = JSON.parse(warnings[0] ?? '[]') as [Record<string, unknown>, string];
    expect(warning[0]).toEqual({ route: 'google.disconnect', reason: 'revoke_failed' });
    expect(warning[0]).not.toHaveProperty('token');
    expect(warnings.join('\n')).toContain('revoke_failed');
    expect(warnings.join('\n')).not.toContain(REFRESH);
    expect(warnings.join('\n')).not.toContain(KEY);

    const again = await disconnect(session(), project(), 'google', cfg, log);
    expect(again).toEqual({ ok: true, pages: 0, forms: 0 });
    expect(await auditCount()).toBe(before + 2);
  });

  it('still deletes the key when the row has no refresh token', async () => {
    await connectGoogle({ refresh: false });
    expect(await acceptGoogleWebhook(post(KEY))).not.toBeNull();
    const out = await disconnect(session(), project(), 'google', cfg, log);
    expect(out).toEqual({ ok: true, pages: 0, forms: 1 });
    expect(seen).toEqual([]);
    expect((await googleRow())?.forms).toBe(0);
    expect(await acceptGoogleWebhook(post(KEY))).toBeNull();
  });

  it('a project with nothing connected writes one audit row and calls Google nothing', async () => {
    seen.length = 0;
    const before = await auditCount(w.b.projectId);
    const out = await disconnect(session(), w.b.projectId, 'google', cfg, log);
    expect(out).toEqual({ ok: true, pages: 0, forms: 0 });
    expect(seen).toEqual([]);
    expect(await auditCount(w.b.projectId)).toBe(before + 1);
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
    `select 1 from audit_log where project_id = $1 and action = 'integration.disconnected' and meta->>'platform' = 'google'`,
    [projectId],
  );
  return res.rowCount ?? 0;
}

async function googleRow() {
  return withSystem(project(), async (tx) => {
    const [hit] = await tx
      .select()
      .from(integrations)
      .where(and(eq(integrations.projectId, project()), eq(integrations.platform, 'google')));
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
