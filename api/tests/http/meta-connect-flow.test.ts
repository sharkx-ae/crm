import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../../src/app.ts';
import { getPool } from '../../src/db/index.ts';
import { memoryTransport, setEmailTransport } from '../../src/lib/email/index.ts';
import { setGraphFetch } from '../../src/modules/whatsapp/graph.ts';
import { rawClient, seedWorld, type World } from '../helpers/db.ts';
import { asSession, signInSuperAdmin } from '../helpers/http.ts';
import { metaTestEnv } from '../helpers/whatsapp.ts';

// L6 S2: what the api tells the connect dialog so Back, a stale sign-in and every failure behave
// (docs/specs/L6-meta-disconnect-and-connect-flow.md). Real routes, real RLS, Graph stubbed with the recorded fixtures.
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
let app: FastifyInstance;
let w: World;
let staff: string;

function stubMeta(over: Partial<Record<string, () => Response>> = {}) {
  setGraphFetch(async (url, init) => {
    const path = new URL(url).pathname.replace(/\/v\d+\.0/, '');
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
  await raw.query(`delete from integrations where platform = 'meta' and project_id in ($1, $2)`, [
    w.a.projectId,
    w.b.projectId,
  ]);
});

const call = (method: 'GET' | 'POST' | 'PUT', url: string, payload?: object) =>
  app.inject({ method, url, headers: asSession(staff), payload });
const connect = async (projectId: string) => {
  const started = await call('POST', `/projects/${projectId}/integrations/meta/connect`, {
    projectId,
  });
  const state = new URL(started.json().oauthUrl as string).searchParams.get('state');
  return call('POST', '/oauth/meta/complete', { code: 'CODE', state });
};
const choices = (projectId: string) =>
  call('GET', `/projects/${projectId}/integrations/meta/choices`);
const choose = (projectId: string, ids: string[]) =>
  call('PUT', `/projects/${projectId}/integrations/meta/choices`, { projectId, ids });
const reasonOf = (res: { json: () => { error?: { details?: { reason?: string } } } }) =>
  res.json().error?.details?.reason;
const n = async (sql: string, args: unknown[]) =>
  Number(((await raw.query(sql, args)).rows[0] as { n: string }).n);

describe('L6 S2: the stage and what is already saved', () => {
  it('before a Page is chosen: the account stage, nothing saved', async () => {
    stubMeta();
    await connect(w.a.projectId);
    const res = await choices(w.a.projectId);
    expect(res.json().stage).toBe('account');
    expect(res.json().choices.every((c: { saved?: boolean }) => !c.saved)).toBe(true);
  });

  it('with no sign-in at all: the account stage with nothing to choose', async () => {
    const res = await choices(w.a.projectId);
    expect(res.json()).toEqual({ choices: [], stage: 'account' });
  });

  it('after the Page: the forms stage with the Page saved, and a saved form comes back marked', async () => {
    stubMeta();
    await connect(w.a.projectId);
    await choose(w.a.projectId, [PAGE]);
    const page = (await choices(w.a.projectId)).json();
    expect(page.stage).toBe('forms');
    expect(page.choices).toContainEqual({
      id: PAGE,
      label: 'Lumiere Aesthetics',
      kind: 'page',
      saved: true,
    });
    expect(page.choices).toContainEqual({ id: FORM, label: 'Botox enquiry', kind: 'form' });

    await choose(w.a.projectId, [FORM]);
    const after = (await choices(w.a.projectId)).json();
    expect(after.choices).toContainEqual({
      id: FORM,
      label: 'Botox enquiry',
      kind: 'form',
      saved: true,
    });
  });

  it('a connected Page with no active forms is still the forms stage (not the Page picker)', async () => {
    stubMeta();
    await connect(w.a.projectId);
    await choose(w.a.projectId, [PAGE]);
    stubMeta({ [`GET /${PAGE}/leadgen_forms`]: () => json(200, { data: [] }) });
    const res = (await choices(w.a.projectId)).json();
    expect(res.stage).toBe('forms');
    expect(res.choices.filter((c: { kind: string }) => c.kind === 'form')).toEqual([]);
    expect(res.choices.filter((c: { kind: string }) => c.kind === 'page')).toHaveLength(1);
  });

  it('saving the same forms again (Back, then Save) adds nothing and does not fail', async () => {
    stubMeta();
    await connect(w.a.projectId);
    await choose(w.a.projectId, [PAGE]);
    expect((await choose(w.a.projectId, [FORM])).statusCode).toBe(200);
    expect((await choose(w.a.projectId, [FORM])).statusCode).toBe(200);
    expect(
      await n('select count(*) n from lead_forms where project_id = $1', [w.a.projectId]),
    ).toBe(1);
  });
});

describe('L6 S2: failures in plain reasons', () => {
  it('a sign-in that is gone says signin_expired (no integration, then no stored Pages)', async () => {
    stubMeta();
    const none = await choose(w.a.projectId, [PAGE]);
    expect(none.statusCode).toBeGreaterThanOrEqual(400);
    expect(reasonOf(none)).toBe('signin_expired');

    await connect(w.a.projectId);
    await raw.query(`delete from integration_tokens where project_id = $1`, [w.a.projectId]);
    expect(reasonOf(await choose(w.a.projectId, [PAGE]))).toBe('signin_expired');

    // Connected, but the stored Page is gone: also an expired sign-in, never a bare "not found".
    await raw.query(`delete from integrations where project_id = $1 and platform = 'meta'`, [
      w.a.projectId,
    ]);
    await connect(w.a.projectId);
    await choose(w.a.projectId, [PAGE]);
    await raw.query(`delete from integration_tokens where project_id = $1`, [w.a.projectId]);
    expect(reasonOf(await choose(w.a.projectId, [FORM]))).toBe('signin_expired');
  });

  it.each([
    ['a dead token (190)', 400, 190, 'page_access_lost'],
    ['not an admin of the Page (200)', 400, 200, 'page_role_missing'],
    ['Facebook is down (500)', 500, 1, 'graph_unavailable'],
    ['throttled or unknown (400)', 400, 4, 'graph_unavailable'],
  ] as const)('listing forms: %s', async (_name, status, code, reason) => {
    stubMeta();
    await connect(w.a.projectId);
    await choose(w.a.projectId, [PAGE]);
    stubMeta({ [`GET /${PAGE}/leadgen_forms`]: () => json(status, { error: { code } }) });
    expect(reasonOf(await choices(w.a.projectId))).toBe(reason);
    expect(reasonOf(await choose(w.a.projectId, [FORM]))).toBe(reason);
  });

  it('choosing the Page: a dead token says page_access_lost, and nothing is saved', async () => {
    stubMeta();
    await connect(w.a.projectId);
    stubMeta({ [`POST /${PAGE}/subscribed_apps`]: () => json(400, { error: { code: 190 } }) });
    expect(reasonOf(await choose(w.a.projectId, [PAGE]))).toBe('page_access_lost');
    expect(
      await n(
        `select count(*) n from integrations where project_id = $1 and platform = 'meta' and status = 'connected'`,
        [w.a.projectId],
      ),
    ).toBe(0);
  });

  it('a form that belongs to another client says form_taken and reveals nothing about them', async () => {
    stubMeta();
    await connect(w.a.projectId);
    await choose(w.a.projectId, [PAGE]);
    await choose(w.a.projectId, [FORM]);
    await connect(w.b.projectId);
    await choose(w.b.projectId, ['100000000000002']);
    const clash = await choose(w.b.projectId, [FORM]);
    expect(clash.statusCode).toBe(409);
    expect(reasonOf(clash)).toBe('form_taken');
    const body = clash.body;
    expect(body).not.toContain(w.a.projectId);
    expect(body).not.toContain(`Client ${w.a.projectId.slice(0, 8)}`);
  });
});
