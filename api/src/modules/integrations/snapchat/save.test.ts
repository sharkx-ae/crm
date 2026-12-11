import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  SNAPCHAT_WEBHOOK_SECRET,
  snapchatPack,
} from '../../../../tests/fixtures/snapchat/contract.ts';
import { rawClient, seedWorld, type World } from '../../../../tests/helpers/db.ts';
import type { Seen } from '../../../../tests/helpers/polled-pack.ts';
import {
  collectingLog,
  polledCfg,
  signIn,
  superSession,
} from '../../../../tests/helpers/polled-world.ts';
import { getPool } from '../../../db/index.ts';
import { withSystem } from '../../../lib/tenant/index.ts';
import { leadForms } from '../../leads/schema.ts';
import { integrations, integrationTokens } from '../hub/schema.ts';
import { NOTE_WEBHOOK_MISSING } from './health.ts';
import { snapchatAdapter } from './index.ts';
import { webhookRef } from './webhook.ts';

// F9b: saving one form twice must not open a second webhook or replace the sealed secret.
// If Snap accepts the create and sealing then throws, the form row rolls back with it.
// If the create itself fails, nothing is stored. A form left without a secret is not a healthy card.

const gate = vi.hoisted(() => ({ failSeal: false }));
vi.mock('../connect/store.ts', async () => {
  const actual = await vi.importActual<typeof import('../connect/store.ts')>('../connect/store.ts');
  return {
    ...actual,
    putToken: async (
      tx: Parameters<typeof actual.putToken>[0],
      ring: Parameters<typeof actual.putToken>[1],
      o: Parameters<typeof actual.putToken>[2],
    ) => {
      if (gate.failSeal && o.accountRef.startsWith('snap_wh:')) throw new Error('seal failed');
      return actual.putToken(tx, ring, o);
    },
  };
});

const FORM = snapchatPack.forms[0];
const OURS = 'http://localhost:4000/webhooks/snapchat';
const raw = rawClient();
let w: World;
const sink = collectingLog();
const log = sink.log;
const project = () => w.a.projectId;
const session = () => superSession(w);
const save = snapchatAdapter.saveChoices;
if (!save) throw new Error('snapchat has no save');

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const createdBody = (formId: string) => ({
  requestStatus: '200',
  webhookIntegrations: [
    {
      subRequestStatus: '200',
      webhookIntegration: {
        formId,
        integrationId: 'wh000000-0000-4000-8000-000000000001',
        webhookUrl: OURS,
        hmacSecret: SNAPCHAT_WEBHOOK_SECRET,
      },
    },
  ],
});

/** List is empty until a create has been accepted, then it reports our own URL. */
function rememberOurs() {
  let posted = 0;
  snapchatPack.stub({
    webhook: (s: Seen) => {
      if (s.method === 'POST') {
        posted += 1;
        const formId =
          (JSON.parse(s.body ?? '{}') as { webhook_integrations?: { form_id?: string }[] })
            .webhook_integrations?.[0]?.form_id ?? FORM;
        return json(200, createdBody(formId));
      }
      if (s.method === 'GET') {
        if (posted === 0) return json(200, { requestStatus: '200', partnerIntegrations: [] });
        return json(200, {
          requestStatus: '200',
          partnerIntegrations: [
            {
              integrationId: 'wh000000-0000-4000-8000-000000000001',
              genericWebhookHandlerInfo: { webhookUrl: OURS },
            },
          ],
        });
      }
      return json(200, { request_status: 'SUCCESS' });
    },
  });
}

const hooks = () => snapchatPack.seen().filter((s) => s.call === 'webhook');

const integrationId = async () => {
  const [row] = await withSystem(project(), (tx) =>
    tx
      .select()
      .from(integrations)
      .where(and(eq(integrations.projectId, project()), eq(integrations.platform, 'snapchat'))),
  );
  if (!row) throw new Error('no integration');
  return row.id;
};

const formCount = async () => {
  const id = await integrationId();
  const rows = await withSystem(project(), (tx) =>
    tx.select({ id: leadForms.id }).from(leadForms).where(eq(leadForms.integrationId, id)),
  );
  return rows.length;
};

const sealed = async () => {
  const id = await integrationId();
  const rows = await withSystem(project(), (tx) =>
    tx
      .select({ encValue: integrationTokens.encValue })
      .from(integrationTokens)
      .where(
        and(
          eq(integrationTokens.integrationId, id),
          eq(integrationTokens.accountRef, webhookRef(FORM)),
        ),
      ),
  );
  return rows.map((r) => r.encValue);
};

const health = async () => {
  const read = await snapchatAdapter.health?.(
    { projectId: project(), integrationId: await integrationId() },
    polledCfg,
  );
  if (!read) throw new Error('no health');
  return read;
};

beforeAll(async () => {
  await raw.connect();
  w = await seedWorld();
  await raw.query(
    `delete from integrations where platform = 'snapchat' and project_id in ($1, $2)`,
    [w.a.projectId, w.b.projectId],
  );
  await raw.query(`delete from lead_forms where external_form_id like 'snapchat:%'`);
  snapchatPack.stub();
  const signed = await signIn(
    { adapter: snapchatAdapter, session: session(), projectId: project() },
    log,
  );
  if (!signed.result.connected) throw new Error('sign-in failed');
  await save(session(), project(), [snapchatPack.accountIds[0]], polledCfg);
});

beforeEach(async () => {
  gate.failSeal = false;
  snapchatPack.stub();
  const id = await integrationId();
  await withSystem(project(), async (tx) => {
    await tx.delete(leadForms).where(eq(leadForms.integrationId, id));
    await tx
      .delete(integrationTokens)
      .where(
        and(
          eq(integrationTokens.integrationId, id),
          eq(integrationTokens.accountRef, webhookRef(FORM)),
        ),
      );
  });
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

describe('Snapchat save', () => {
  it('saving the same form twice does not create a second webhook or replace the sealed secret', async () => {
    rememberOurs();
    await save(session(), project(), [FORM], polledCfg);
    const first = await sealed();
    expect(first).toHaveLength(1);
    expect(first[0]).not.toContain(SNAPCHAT_WEBHOOK_SECRET);
    expect(hooks().map((s) => s.method)).toEqual(['GET', 'POST']);

    await save(session(), project(), [FORM], polledCfg);
    expect(hooks().map((s) => s.method)).toEqual(['GET', 'POST', 'GET']);
    expect(await sealed()).toEqual(first);
    expect(await formCount()).toBe(1);
    expect(sink.lines.join('\n')).not.toContain(SNAPCHAT_WEBHOOK_SECRET);
  });

  it('a seal failure after Snap created the webhook rolls the form back', async () => {
    gate.failSeal = true;
    const err = await save(session(), project(), [FORM], polledCfg).then(
      () => null,
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(Error);
    expect(String(err)).not.toContain(SNAPCHAT_WEBHOOK_SECRET);
    expect(hooks().some((s) => s.method === 'POST')).toBe(true);
    expect(await formCount()).toBe(0);
    expect(await sealed()).toEqual([]);
    expect(await health()).toEqual({ status: 'connected', note: null });
  });

  it('a failed create stores nothing, and a form without a secret is not a healthy card', async () => {
    snapchatPack.stub({
      webhook: (s) =>
        s.method === 'POST' ? json(503, {}) : json(200, { partnerIntegrations: [] }),
    });
    await expect(save(session(), project(), [FORM], polledCfg)).rejects.toMatchObject({
      code: 'INTEGRATION_ERROR',
      details: { reason: 'snapchat_unavailable' },
    });
    expect(await formCount()).toBe(0);
    expect(await sealed()).toEqual([]);
    expect(await health()).toEqual({ status: 'connected', note: null });

    const id = await integrationId();
    await withSystem(project(), (tx) =>
      tx.insert(leadForms).values({
        projectId: project(),
        integrationId: id,
        externalFormId: `snapchat:${FORM}`,
        name: 'Villa',
        mapping: {},
      }),
    );
    expect(await health()).toEqual({ status: 'needs_attention', note: NOTE_WEBHOOK_MISSING });
  });
});
