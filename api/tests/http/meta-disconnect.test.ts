import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../../src/app.ts';
import { getPool } from '../../src/db/index.ts';
import { parseKeyring } from '../../src/lib/crypto/index.ts';
import { memoryTransport, setEmailTransport } from '../../src/lib/email/index.ts';
import type { ConnectConfig } from '../../src/modules/integrations/connect/config.ts';
import { processLeadgen } from '../../src/modules/integrations/meta/service.ts';
import { setGraphFetch } from '../../src/modules/whatsapp/graph.ts';
import { rawClient, seedWorld, type World } from '../helpers/db.ts';
import { asSession, seedUser, signIn, signInSuperAdmin } from '../helpers/http.ts';
import { metaTestEnv, TEST_APP_ID, TEST_APP_SECRET, TEST_ENC_KEY } from '../helpers/whatsapp.ts';

// L6 S1: Disconnect for Meta Lead Ads (docs/specs/L6-meta-disconnect-and-connect-flow.md). Real routes, real RLS,
// Graph stubbed with the recorded fixtures.
const root = join(import.meta.dirname, '..', 'fixtures', 'meta');
const fixture = <T = unknown>(name: string): T =>
  JSON.parse(readFileSync(join(root, `${name}.json`), 'utf8')) as T;
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

const PAGE = '100000000000001';
// A form id of this file's own: the platform id is globally unique, and other test files hold the fixture's one.
const FORM = `29${Date.now()}${Math.floor(Math.random() * 1000)}`;
const enqueue = vi.fn(async () => 'job-1');
const mail = memoryTransport();
const raw = rawClient();
const warnings: Record<string, unknown>[] = [];
let app: FastifyInstance;
let w: World;
let staff: string;

const cfg = (): ConnectConfig => ({
  meta: { appId: TEST_APP_ID, appSecret: TEST_APP_SECRET, graphVersion: 'v27.0', limited: false },
  google: null,
  ring: parseKeyring(TEST_ENC_KEY),
  stateSecret: 'test-internal-token-0123456789abcdef-test',
  apiUrl: 'http://localhost:4000',
  appUrl: 'http://localhost:3000',
});

type GraphCall = { method: string; path: string; url: string };
let seen: GraphCall[] = [];
function stubMeta(over: Partial<Record<string, () => Response>> = {}) {
  seen = [];
  setGraphFetch(async (url, init) => {
    const path = new URL(url).pathname.replace(/\/v\d+\.0/, '');
    seen.push({ method: init.method ?? 'GET', path, url });
    const hit = over[`${init.method} ${path}`];
    if (hit) return hit();
    if (path === '/oauth/access_token') return json(200, fixture('oauth-token'));
    if (path === '/me/accounts') return json(200, fixture('pages'));
    if (path === '/debug_token') return json(200, fixture('debug-token'));
    if (path.endsWith('/leadgen_forms'))
      return json(200, { data: [{ id: FORM, name: 'Botox enquiry', status: 'ACTIVE' }] });
    if (path.endsWith('/subscribed_apps')) return json(200, fixture('subscribe'));
    if (path === `/${FORM}`) return json(200, fixture('form-questions'));
    return json(404, { error: { code: 100 } });
  });
}

beforeAll(async () => {
  await raw.connect();
  setEmailTransport(mail);
  app = await buildApp(metaTestEnv(), { enqueue: enqueue as never });
  await app.ready();
  w = await seedWorld();
  staff = (await signInSuperAdmin(app, mail)).token;
});
afterEach(() => {
  setGraphFetch(undefined);
});
afterAll(async () => {
  await app.close();
  await raw.end();
  setEmailTransport(undefined);
  await getPool().end();
});
beforeEach(async () => {
  warnings.length = 0;
  // Every test starts from a client with no Meta connection at all.
  await raw.query(`delete from integrations where platform = 'meta' and project_id in ($1, $2)`, [
    w.a.projectId,
    w.b.projectId,
  ]);
});

const call = (
  method: 'GET' | 'POST' | 'PUT',
  url: string,
  payload?: object,
  token: string = staff,
) => app.inject({ method, url, headers: asSession(token), payload });
const connect = async (projectId: string) => {
  const started = await call('POST', `/projects/${projectId}/integrations/meta/connect`, {
    projectId,
  });
  const state = new URL(started.json().oauthUrl as string).searchParams.get('state');
  return call('POST', '/oauth/meta/complete', { code: 'CODE', state });
};
const choose = (projectId: string, ids: string[]) =>
  call('PUT', `/projects/${projectId}/integrations/meta/choices`, { projectId, ids });
/** Sign in, choose the Page, choose the form: the fully connected state. */
async function connectedWith(projectId: string, page = PAGE) {
  stubMeta();
  expect((await connect(projectId)).statusCode).toBe(200);
  expect((await choose(projectId, [page])).statusCode).toBe(200);
  expect((await choose(projectId, [FORM])).statusCode).toBe(200);
}
const disconnect = (projectId: string, token: string = staff, platform = 'meta') =>
  call('POST', `/projects/${projectId}/integrations/${platform}/disconnect`, { projectId }, token);
const one = async <T>(sql: string, args: unknown[]) =>
  ((await raw.query(sql, args)).rows[0] ?? null) as T | null;
const count = async (sql: string, args: unknown[]) =>
  Number(((await raw.query(sql, args)).rows[0] as { n: string }).n);
const snapshot = async (projectId: string) => ({
  leads: await count('select count(*) n from leads where project_id = $1', [projectId]),
  contacts: await count('select count(*) n from contacts where project_id = $1', [projectId]),
  conversations: await count('select count(*) n from wa_conversations where project_id = $1', [
    projectId,
  ]),
  numbers: await count('select count(*) n from wa_numbers where project_id = $1', [projectId]),
});
const audits = (projectId: string) =>
  raw.query<{ meta: Record<string, unknown> }>(
    `select meta from audit_log where project_id = $1 and action = 'integration.disconnected' order by at`,
    [projectId],
  );

describe('L6 S1: disconnect Meta', () => {
  it('removes tokens and forms, resets the row, audits once with counts, and keeps every lead', async () => {
    await connectedWith(w.a.projectId);
    const before = await snapshot(w.a.projectId);
    const base = (await audits(w.a.projectId)).rows.length;
    expect(before.leads).toBeGreaterThan(0);

    const res = await disconnect(w.a.projectId);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true, pages: 1, forms: 1 });

    expect(
      await count(
        `select count(*) n from integration_tokens t join integrations i on i.id = t.integration_id where i.project_id = $1 and i.platform = 'meta'`,
        [w.a.projectId],
      ),
    ).toBe(0);
    expect(
      await count('select count(*) n from lead_forms where project_id = $1', [w.a.projectId]),
    ).toBe(0);
    expect(
      await one(
        `select status, mode, account_label, note from integrations where project_id = $1 and platform = 'meta'`,
        [w.a.projectId],
      ),
    ).toEqual({ status: 'not_connected', mode: 'awaiting', account_label: null, note: null });
    expect(await snapshot(w.a.projectId)).toEqual(before);

    const all = (await audits(w.a.projectId)).rows;
    expect(all).toHaveLength(base + 1);
    const rows = all.slice(-1);
    expect(rows[0]?.meta).toEqual({ platform: 'meta', pages: 1, forms: 1 });
    expect(JSON.stringify(rows)).not.toMatch(/EAAFIXTURE|Lumiere|Botox/);
    expect(
      await count(`select count(*) n from change_feed where project_id = $1 and kind = 'health'`, [
        w.a.projectId,
      ]),
    ).toBeGreaterThan(0);
  });

  it('asks Meta to stop sending the Page after the commit, and a Graph failure never fails it', async () => {
    await connectedWith(w.a.projectId);
    stubMeta({ [`DELETE /${PAGE}/subscribed_apps`]: () => json(500, { error: { code: 1 } }) });
    const res = await disconnect(w.a.projectId);
    expect(res.statusCode).toBe(200);
    const del = seen.filter((c) => c.method === 'DELETE');
    expect(del.map((c) => c.path)).toEqual([`/${PAGE}/subscribed_apps`]);
    // The tokens are gone although Meta did not answer.
    expect(
      await count('select count(*) n from integration_tokens where project_id = $1', [
        w.a.projectId,
      ]),
    ).toBe(0);
    expect(
      (
        await one<{ status: string }>(
          `select status from integrations where project_id = $1 and platform = 'meta'`,
          [w.a.projectId],
        )
      )?.status,
    ).toBe('not_connected');
  });

  it('a network failure or timeout from Meta is swallowed too', async () => {
    await connectedWith(w.a.projectId);
    setGraphFetch(async () => {
      throw new Error('socket hang up');
    });
    expect((await disconnect(w.a.projectId)).statusCode).toBe(200);
    expect(
      await count('select count(*) n from lead_forms where project_id = $1', [w.a.projectId]),
    ).toBe(0);
  });

  it('is idempotent: a second call is ok, removes nothing, calls no Graph, and audits once more', async () => {
    await connectedWith(w.a.projectId);
    const base = (await audits(w.a.projectId)).rows.length;
    expect((await disconnect(w.a.projectId)).statusCode).toBe(200);
    stubMeta();
    const again = await disconnect(w.a.projectId);
    expect(again.statusCode).toBe(200);
    expect(again.json()).toEqual({ ok: true, pages: 0, forms: 0 });
    expect(seen).toHaveLength(0);
    expect((await audits(w.a.projectId)).rows).toHaveLength(base + 2);
  });

  it('with no Meta connection at all it is ok (and writes the one audit row the route declares)', async () => {
    const res = await disconnect(w.b.projectId);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true, pages: 0, forms: 0 });
  });

  it('a setup that was never finished (signed in, no Page chosen) is cleaned without calling Meta', async () => {
    stubMeta();
    expect((await connect(w.a.projectId)).statusCode).toBe(200);
    seen = [];
    const res = await disconnect(w.a.projectId);
    expect(res.json()).toEqual({ ok: true, pages: 2, forms: 0 });
    expect(seen).toHaveLength(0);
    expect(
      await count('select count(*) n from integration_tokens where project_id = $1', [
        w.a.projectId,
      ]),
    ).toBe(0);
  });

  it('frees the form for another client, and the same client can connect again from scratch', async () => {
    await connectedWith(w.a.projectId);
    // While A holds it, B is refused.
    stubMeta();
    await connect(w.b.projectId);
    await choose(w.b.projectId, [PAGE]);
    expect((await choose(w.b.projectId, [FORM])).statusCode).toBe(409);

    await disconnect(w.a.projectId);
    stubMeta();
    expect((await choose(w.b.projectId, [FORM])).statusCode).toBe(200);
    expect(
      await count(
        `select count(*) n from lead_forms where project_id = $1 and external_form_id = $2`,
        [w.b.projectId, FORM],
      ),
    ).toBe(1);

    // A, from scratch (a different form id would be needed for the same form, so just the Page).
    expect((await connect(w.a.projectId)).statusCode).toBe(200);
    expect((await choose(w.a.projectId, [PAGE])).statusCode).toBe(200);
    expect(
      (
        await one<{ status: string }>(
          `select status from integrations where project_id = $1 and platform = 'meta'`,
          [w.a.projectId],
        )
      )?.status,
    ).toBe('connected');
  });

  it('a lead delivery for the disconnected form is skipped as unrouted, not crashed on, not retried', async () => {
    await connectedWith(w.a.projectId);
    await disconnect(w.a.projectId);
    stubMeta();
    const out = await processLeadgen(fixture('leadgen-webhook'), cfg(), {
      warn: (o) => void warnings.push(o),
    });
    expect(out).toEqual({ ingested: 0, skipped: { unrouted: 1 } });
  });

  it('two disconnects at once both answer ok and leave one clean state', async () => {
    await connectedWith(w.a.projectId);
    stubMeta();
    const [x, y] = await Promise.all([disconnect(w.a.projectId), disconnect(w.a.projectId)]);
    expect([x.statusCode, y.statusCode]).toEqual([200, 200]);
    const counts = [x.json(), y.json()].map((r) => r.pages + r.forms).sort();
    expect(counts).toEqual([0, 2]);
    expect(
      await count('select count(*) n from integration_tokens where project_id = $1', [
        w.a.projectId,
      ]),
    ).toBe(0);
  });

  /**
   * Holds the connection's row lock the way Disconnect does, starts `work` (which must wait for it), lets Disconnect's
   * changes commit, then returns what `work` answered. Without the lock a sign-in or a save that read the old status
   * would write over the reset ("connected" again, no forms, the Page already unsubscribed).
   */
  async function whileBeingTakenApart<T>(projectId: string, work: () => Promise<T>): Promise<T> {
    await raw.query('begin');
    try {
      await raw.query(
        `select id from integrations where project_id = $1 and platform = 'meta' for update`,
        [projectId],
      );
      let settled = false;
      const pending = work().finally(() => {
        settled = true;
      });
      await new Promise((r) => setTimeout(r, 400));
      expect(settled, 'it must wait for the lock').toBe(false);
      await raw.query('delete from lead_forms where project_id = $1', [projectId]);
      await raw.query('delete from integration_tokens where project_id = $1', [projectId]);
      await raw.query(
        `update integrations set status = 'not_connected', mode = 'awaiting', account_label = null, note = null
           where project_id = $1 and platform = 'meta'`,
        [projectId],
      );
      await raw.query('commit');
      return await pending;
    } catch (err) {
      await raw.query('rollback').catch(() => {});
      throw err;
    }
  }

  it('a sign-in that returns while the connection is taken apart waits its turn and starts over', async () => {
    await connectedWith(w.a.projectId);
    stubMeta();
    const started = await call('POST', `/projects/${w.a.projectId}/integrations/meta/connect`, {
      projectId: w.a.projectId,
    });
    const state = new URL(started.json().oauthUrl as string).searchParams.get('state');
    const res = await whileBeingTakenApart(w.a.projectId, () =>
      call('POST', '/oauth/meta/complete', { code: 'CODE', state }),
    );
    expect(res.statusCode).toBe(200);
    const row = await one<{ status: string }>(
      `select status from integrations where project_id = $1 and platform = 'meta'`,
      [w.a.projectId],
    );
    // A fresh sign-in on a clean row: not connected, with the list of Pages to choose from again.
    expect(row?.status).toBe('not_connected');
    expect(
      await count('select count(*) n from integration_tokens where project_id = $1', [
        w.a.projectId,
      ]),
    ).toBeGreaterThan(0);
    expect(
      await count('select count(*) n from lead_forms where project_id = $1', [w.a.projectId]),
    ).toBe(0);
  });

  it('a forms save that waits for Disconnect saves nothing and says the sign-in expired', async () => {
    await connectedWith(w.a.projectId);
    stubMeta();
    const res = await whileBeingTakenApart(w.a.projectId, () => choose(w.a.projectId, [FORM]));
    expect(res.statusCode).toBeGreaterThanOrEqual(400);
    expect(res.json().error?.details?.reason).toBe('signin_expired');
    expect(
      await count('select count(*) n from lead_forms where project_id = $1', [w.a.projectId]),
    ).toBe(0);
  });

  it('never writes a token, a Page id or a name to the log', async () => {
    await connectedWith(w.a.projectId);
    stubMeta({ [`DELETE /${PAGE}/subscribed_apps`]: () => json(400, { error: { code: 190 } }) });
    const lines: string[] = [];
    const spy = vi.spyOn(process.stdout, 'write').mockImplementation(((chunk: unknown) => {
      lines.push(String(chunk));
      return true;
    }) as never);
    try {
      expect((await disconnect(w.a.projectId)).statusCode).toBe(200);
    } finally {
      spy.mockRestore();
    }
    expect(lines.join('')).not.toMatch(/EAAFIXTURE|Lumiere|100000000000001|appsecret_proof/);
  });
});

describe('L6 S1: who may disconnect', () => {
  it('another client’s project is a 404 for a client user, and nothing changes', async () => {
    await connectedWith(w.b.projectId);
    const base = (await audits(w.b.projectId)).rows.length;
    const intruder = await seedUser({ role: 'client', projectId: w.a.projectId });
    const { token } = await signIn(app, mail, intruder.email);
    const res = await disconnect(w.b.projectId, token);
    expect(res.statusCode).toBe(404);
    expect(
      await count('select count(*) n from lead_forms where project_id = $1', [w.b.projectId]),
    ).toBe(1);
    expect(
      (
        await one<{ status: string }>(
          `select status from integrations where project_id = $1 and platform = 'meta'`,
          [w.b.projectId],
        )
      )?.status,
    ).toBe('connected');
    expect((await audits(w.b.projectId)).rows).toHaveLength(base);
  });

  it('a client user may disconnect its own client (integration.manage is open to every role)', async () => {
    await connectedWith(w.a.projectId);
    const own = await seedUser({ role: 'client', projectId: w.a.projectId });
    const { token } = await signIn(app, mail, own.email);
    expect((await disconnect(w.a.projectId, token)).statusCode).toBe(200);
  });

  it('no session is refused, a body for another project is a 422, an unsupported platform is a 422', async () => {
    const anon = await app.inject({
      method: 'POST',
      url: `/projects/${w.a.projectId}/integrations/meta/disconnect`,
      payload: { projectId: w.a.projectId },
    });
    expect(anon.statusCode).toBeGreaterThanOrEqual(400);
    const mismatch = await call('POST', `/projects/${w.a.projectId}/integrations/meta/disconnect`, {
      projectId: w.b.projectId,
    });
    expect(mismatch.statusCode).toBe(422);
    const website = await disconnect(w.a.projectId, staff, 'website');
    expect(website.statusCode).toBe(422);
    expect(website.json().error.details.reason).toBe('no_disconnect');
  });
});

describe('L6 S1: a lead in flight while the connection is taken apart', () => {
  it('a refused token after Disconnect does not turn the card into Broken', async () => {
    const { markBroken } = await import('../../src/modules/integrations/_shared/leads.ts');
    await connectedWith(w.a.projectId);
    const row = await one<{ id: string }>(
      `select id from integrations where project_id = $1 and platform = 'meta'`,
      [w.a.projectId],
    );
    await disconnect(w.a.projectId);
    await markBroken(w.a.projectId, row?.id as string, 'page_access');
    expect(
      (
        await one<{ status: string; note: string | null }>(
          `select status, note from integrations where id = $1`,
          [row?.id],
        )
      )?.status,
    ).toBe('not_connected');
  });
});
