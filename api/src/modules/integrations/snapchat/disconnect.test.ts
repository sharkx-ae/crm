import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  SNAPCHAT_WEBHOOK_SECRET,
  snapchatPack,
} from '../../../../tests/fixtures/snapchat/contract.ts';
import { rawClient, seedWorld, type World } from '../../../../tests/helpers/db.ts';
import type { Seen } from '../../../../tests/helpers/polled-pack.ts';
import {
  collectingLog,
  connectFully,
  polledCfg,
  superSession,
} from '../../../../tests/helpers/polled-world.ts';
import { getPool } from '../../../db/index.ts';
import { withSystem } from '../../../lib/tenant/index.ts';
import { leads } from '../../leads/schema.ts';
import { getToken } from '../connect/store.ts';
import { integrations, integrationTokens } from '../hub/schema.ts';
import { disconnect } from '../hub/service.ts';
import { snapchatAdapter } from './index.ts';
import { acceptSnapchatWebhook, signSnapchatBody, webhookRef } from './webhook.ts';

// F9b: disconnect deletes a webhook that points at us, leaves a foreign URL, and drops the sealed secret.
// A later delivery is not ingested. A Snap outage does not remove the secret.
const FORM = snapchatPack.forms[0] as string;
const OURS = 'http://localhost:4000/webhooks/snapchat';
const FOREIGN = 'https://other.example.test/hook';
const OURS_ID = '26ed0a8c-27fd-4d28-aec7-9d21bcd0fae1';
const FOREIGN_ID = 'e8351e8d-3c39-42f7-9f65-cf3cc0a55067';
const raw = rawClient();
let w: World;
const sink = collectingLog();
const log = sink.log;
const project = () => w.a.projectId;
const session = () => superSession(w);
const who = () => ({ adapter: snapchatAdapter, session: session(), projectId: project() });

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

/** List returns one webhook. Delete would succeed. Create is not part of disconnect. */
function listAs(url: string, integrationId: string) {
  return (s: Seen): Response => {
    if (s.method === 'DELETE') return json(200, { request_status: 'SUCCESS' });
    if (s.method === 'GET') {
      return json(200, {
        requestStatus: '200',
        partnerIntegrations: [{ integrationId, genericWebhookHandlerInfo: { webhookUrl: url } }],
      });
    }
    return json(404, {});
  };
}

const secretRow = () =>
  withSystem(project(), async (tx) => {
    const [integration] = await tx
      .select()
      .from(integrations)
      .where(and(eq(integrations.projectId, project()), eq(integrations.platform, 'snapchat')));
    if (!integration) return null;
    const tok = polledCfg.ring
      ? await getToken(tx, polledCfg.ring, {
          projectId: project(),
          integrationId: integration.id,
          accountRef: webhookRef(FORM),
        })
      : null;
    const refs = await tx
      .select({ accountRef: integrationTokens.accountRef })
      .from(integrationTokens)
      .where(eq(integrationTokens.integrationId, integration.id));
    return { status: integration.status, secret: tok?.value ?? null, refs };
  });

async function laterDelivery(leadId: string) {
  const body = Buffer.from(
    JSON.stringify({
      form_id: FORM,
      lead_id: leadId,
      first_name: 'Lina',
      email: `${leadId}@example.test`,
    }),
  );
  const signed = signSnapchatBody(SNAPCHAT_WEBHOOK_SECRET, body, '1740506902');
  const ring = polledCfg.ring;
  if (!ring) throw new Error('no keyring');
  const accepted = await acceptSnapchatWebhook(body, signed.signature, signed.timestamp, ring);
  const found = await withSystem(project(), (tx) =>
    tx.select().from(leads).where(eq(leads.externalId, leadId)),
  );
  return { accepted, leads: found.length };
}

beforeAll(async () => {
  await raw.connect();
  w = await seedWorld();
  await raw.query(
    `delete from integrations where platform = 'snapchat' and project_id in ($1, $2)`,
    [w.a.projectId, w.b.projectId],
  );
  await raw.query(`delete from lead_forms where external_form_id like 'snapchat:%'`);
});
beforeEach(async () => {
  snapchatPack.stub();
  await connectFully(snapchatPack, who(), log);
});
afterAll(async () => {
  snapchatPack.resetNetwork();
  await raw.query('delete from lead_forms where project_id in ($1, $2)', [
    w.a.projectId,
    w.b.projectId,
  ]);
  await raw.end();
  await getPool().end();
});

describe('Snapchat disconnect', () => {
  it('deletes our webhook and the sealed secret, and a later delivery is not ingested', async () => {
    snapchatPack.stub({ webhook: listAs(OURS, OURS_ID) });
    const out = await disconnect(session(), project(), 'snapchat', polledCfg, log);
    expect(out).toEqual({ ok: true, pages: 0, forms: 1 });
    const calls = snapchatPack.seen();
    expect(calls.map((c) => c.method)).toEqual(['GET', 'DELETE']);
    expect(calls[1]?.url.pathname).toBe(`/v1/lead_gen/integrations/${OURS_ID}`);
    const row = await secretRow();
    expect(row?.status).toBe('not_connected');
    expect(row?.secret).toBeNull();
    expect(row?.refs.some((r) => r.accountRef.startsWith('snap_wh:'))).toBe(false);
    const audit = await raw.query(
      `select meta::text as meta from audit_log where project_id = $1 and action = 'integration.disconnected' order by at desc limit 1`,
      [project()],
    );
    const meta = String(audit.rows[0]?.meta);
    expect(meta).not.toContain(SNAPCHAT_WEBHOOK_SECRET);
    expect(meta).not.toContain('SCFIXTUREaccess');
    expect(sink.lines.join('\n')).not.toContain(SNAPCHAT_WEBHOOK_SECRET);
    expect(await laterDelivery('SC-AFTER-OURS')).toEqual({ accepted: null, leads: 0 });
  });

  it('does not delete a foreign webhook, and a later delivery is not ingested', async () => {
    snapchatPack.stub({ webhook: listAs(FOREIGN, FOREIGN_ID) });
    const out = await disconnect(session(), project(), 'snapchat', polledCfg, log);
    expect(out.forms).toBe(1);
    const calls = snapchatPack.seen();
    expect(calls.some((c) => c.method === 'DELETE' || c.method === 'POST')).toBe(false);
    expect(calls.some((c) => c.url.toString().includes(FOREIGN_ID))).toBe(false);
    const row = await secretRow();
    expect(row?.status).toBe('not_connected');
    expect(row?.secret).toBeNull();
    expect(await laterDelivery('SC-AFTER-FOREIGN')).toEqual({ accepted: null, leads: 0 });
  });

  it('a Snap outage leaves the sealed secret, so the lead is not dropped', async () => {
    snapchatPack.stub({ webhook: () => json(503, {}) });
    await expect(
      disconnect(session(), project(), 'snapchat', polledCfg, log),
    ).rejects.toMatchObject({
      code: 'INTEGRATION_ERROR',
    });
    const row = await secretRow();
    expect(row?.status).not.toBe('not_connected');
    expect(row?.secret).toBe(SNAPCHAT_WEBHOOK_SECRET);
    const body = Buffer.from(
      JSON.stringify({ form_id: FORM, lead_id: 'SC-DURING-OUTAGE', first_name: 'Lina' }),
    );
    const signed = signSnapchatBody(SNAPCHAT_WEBHOOK_SECRET, body, '1740506902');
    const ring = polledCfg.ring;
    if (!ring) throw new Error('no keyring');
    expect(
      await acceptSnapchatWebhook(body, signed.signature, signed.timestamp, ring),
    ).not.toBeNull();
  });
});
