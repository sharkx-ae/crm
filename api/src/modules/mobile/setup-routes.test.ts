import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { rawClient, seedWorld, type World } from '../../../tests/helpers/db.ts';
import {
  asSession,
  freshIp,
  seedUser,
  signIn,
  signInSuperAdmin,
} from '../../../tests/helpers/http.ts';
import { metaTestEnv, TEST_ENC_KEY } from '../../../tests/helpers/whatsapp.ts';
import { buildApp } from '../../app.ts';
import { okResponse } from '../../contracts/auth.ts';
import {
  googleWebhookResponse,
  leadFormsResponse,
  listChoicesResponse,
} from '../../contracts/hub.ts';
import { getPool } from '../../db/index.ts';
import { parseKeyring } from '../../lib/crypto/index.ts';
import { memoryTransport, setEmailTransport } from '../../lib/email/index.ts';
import { withSystem } from '../../lib/tenant/index.ts';
import { ensureIntegration, putToken } from '../integrations/connect/store.ts';
import { KEY_REF } from '../integrations/google/service.ts';
import { leadForms } from '../leads/schema.ts';

// M16 S3: the phone twins of the account, forms, fields and Google link and key routes, as the four people of M13 S2.
// The paths and bodies here are the ones app/src/lib/api/endpoints.ts sends (its own test pins them).
type Who = 'superAdmin' | 'manager' | 'client' | 'otherClient';
const EVERYONE: Who[] = ['superAdmin', 'manager', 'client'];
const KEY = 'phoneTestGoogleKey'.padEnd(43, 'k'); // the shape of a real one

let app: FastifyInstance;
let world: World;
let forms: { a: string; b: string };
const tokens = {} as Record<Who, string>;
const db = rawClient();

const phone = (who: Who, method: 'GET' | 'PUT', path: string, body?: unknown) =>
  app.inject({
    method,
    url: `/m/v1${path}`,
    payload: body as object | undefined,
    headers: { authorization: `Bearer ${tokens[who]}` },
    remoteAddress: freshIp(),
  });
const web = (who: Who, path: string) =>
  app.inject({ method: 'GET', url: path, headers: asSession(tokens[who]) });

/** A signed-in Google connection with its webhook key and one form. */
async function googleFor(projectId: string): Promise<string> {
  const ring = parseKeyring(TEST_ENC_KEY);
  return withSystem(projectId, async (tx) => {
    const integration = await ensureIntegration(tx, projectId, 'google', 'fixture');
    await putToken(tx, ring, {
      projectId,
      integrationId: integration.id,
      accountRef: KEY_REF,
      value: KEY,
      expiresAt: null,
    });
    const [form] = await tx
      .insert(leadForms)
      .values({
        projectId,
        integrationId: integration.id,
        externalFormId: `phone-${randomUUID()}`,
        name: 'Brochure request',
        mapping: { full_name: 'name' },
      })
      .returning({ id: leadForms.id });
    return form?.id as string;
  });
}

const audits = async (action: string, projectId: string) =>
  Number(
    (
      await db.query<{ n: string }>(
        'select count(*)::text as n from audit_log where action = $1 and project_id = $2',
        [action, projectId],
      )
    ).rows[0]?.n,
  );
const mappingOf = async (id: string) =>
  (await db.query('select mapping from lead_forms where id = $1', [id])).rows[0]?.mapping;
const accountOf = async (projectId: string) =>
  (
    await db.query(
      "select account_label from integrations where project_id = $1 and platform = 'google'",
      [projectId],
    )
  ).rows[0]?.account_label;

beforeAll(async () => {
  await db.connect();
  const mail = memoryTransport();
  setEmailTransport(mail);
  app = await buildApp(metaTestEnv(), {});
  await app.ready();
  world = await seedWorld();
  const { a, b } = world;
  await db.query(`delete from integrations where project_id in ($1, $2)`, [
    a.projectId,
    b.projectId,
  ]);
  const tokenOf = async (o: Parameters<typeof seedUser>[0]) =>
    (await signIn(app, mail, (await seedUser(o)).email)).token;
  tokens.superAdmin = (await signInSuperAdmin(app, mail)).token;
  tokens.manager = await tokenOf({ role: 'manager' });
  tokens.client = await tokenOf({ role: 'client', projectId: a.projectId });
  tokens.otherClient = await tokenOf({ role: 'client', projectId: b.projectId });
  forms = { a: await googleFor(a.projectId), b: await googleFor(b.projectId) };
});
afterAll(async () => {
  await db.end();
  await app.close();
  setEmailTransport(undefined);
  await getPool().end();
});
beforeEach(async () => {
  await db.query('update lead_forms set mapping = $2 where id = any($1)', [
    [forms.a, forms.b],
    { full_name: 'name' },
  ]);
  await db.query(
    "update integrations set status = 'connected', account_label = 'ads@example.test' where platform = 'google' and project_id in ($1, $2)",
    [world.a.projectId, world.b.projectId],
  );
});

const base = (projectId: string) => `/projects/${projectId}/integrations`;

describe('reading the choices, the forms and the Google link and key', () => {
  it('staff and a client user of the project read what the web reads', async () => {
    const p = base(world.a.projectId);
    for (const [path, schema] of [
      [`${p}/meta/choices`, listChoicesResponse],
      [`${p}/google/choices`, listChoicesResponse],
      [`${p}/google/forms`, leadFormsResponse],
      [`${p}/google/webhook`, googleWebhookResponse],
    ] as const) {
      for (const who of EVERYONE) {
        const res = await phone(who, 'GET', path);
        expect(res.statusCode, `${who} ${path} ${res.body}`).toBe(200);
        expect(schema.parse(res.json())).toEqual((await web(who, path)).json());
      }
    }
  });

  it('the forms list is the connected forms, without the key row', async () => {
    const res = await phone('client', 'GET', `${base(world.a.projectId)}/google/forms`);
    expect(res.json().forms).toEqual([
      { id: forms.a, name: 'Brochure request', mapping: { full_name: 'name' } },
    ]);
  });

  it('the key is answered with no-store', async () => {
    const res = await phone('client', 'GET', `${base(world.a.projectId)}/google/webhook`);
    expect(res.json().key).toBe(KEY);
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('a client user of another client project gets 404, and no key', async () => {
    const p = base(world.a.projectId);
    for (const path of ['meta/choices', 'google/forms', 'google/webhook']) {
      const res = await phone('otherClient', 'GET', `${p}/${path}`);
      expect(res.statusCode, path).toBe(404);
      expect(res.body).not.toContain(KEY);
    }
  });

  it('forms of a connector that has no sign-in are refused, as on the web', async () => {
    const res = await phone('manager', 'GET', `${base(world.a.projectId)}/website/forms`);
    expect(res.statusCode).toBe(422);
  });
});

describe('a sign-in left on the web before the account was chosen', () => {
  // The card says "not connected" until then; only the list of accounts tells the phone that there is something to finish.
  it('the phone reads the accounts that wait, for this client project only', async () => {
    const { a } = world;
    await withSystem(a.projectId, async (tx) => {
      const { id } = await ensureIntegration(tx, a.projectId, 'meta', 'fixture');
      await putToken(tx, parseKeyring(TEST_ENC_KEY), {
        projectId: a.projectId,
        integrationId: id,
        accountRef: '900001',
        value: JSON.stringify({ t: 'fixture-page-token', n: 'Example Page' }),
        expiresAt: null,
      });
    });
    const hub = await phone('client', 'GET', base(a.projectId));
    expect(hub.json().cards.find((c: { platform: string }) => c.platform === 'meta').status).toBe(
      'not_connected',
    );
    const res = await phone('client', 'GET', `${base(a.projectId)}/meta/choices`);
    expect(res.json()).toEqual({
      choices: [{ id: '900001', label: 'Example Page', kind: 'page' }],
      stage: 'account',
    });
    expect(res.body).not.toContain('fixture-page-token');
    const other = await phone('otherClient', 'GET', `${base(a.projectId)}/meta/choices`);
    expect(other.statusCode).toBe(404);
  });
});

describe('PUT /m/v1/projects/:projectId/integrations/:platform/choices', () => {
  const path = (projectId: string) => `${base(projectId)}/google/choices`;

  it('saves the account, with one audit row each time', async () => {
    const { a } = world;
    for (const who of EVERYONE) {
      const before = await audits('integration.choices_saved', a.projectId);
      const res = await phone(who, 'PUT', path(a.projectId), {
        projectId: a.projectId,
        ids: ['123-456-7890'],
      });
      expect(res.statusCode, `${who} ${res.body}`).toBe(200);
      okResponse.parse(res.json());
      expect(await audits('integration.choices_saved', a.projectId)).toBe(before + 1);
      expect(await accountOf(a.projectId)).toBe('ads@example.test · 1234567890');
    }
  });

  it('writes nothing for another client project, a body that names another one, or more than 50 ids', async () => {
    const { a, b } = world;
    const before = await audits('integration.choices_saved', a.projectId);
    const body = { projectId: a.projectId, ids: ['1234567890'] };
    expect((await phone('otherClient', 'PUT', path(a.projectId), body)).statusCode).toBe(404);
    const crossed = { projectId: b.projectId, ids: ['1234567890'] };
    expect((await phone('manager', 'PUT', path(a.projectId), crossed)).statusCode).toBe(422);
    const many = { projectId: a.projectId, ids: Array.from({ length: 51 }, (_, i) => `${i}`) };
    expect((await phone('manager', 'PUT', path(a.projectId), many)).statusCode).toBe(422);
    expect(await audits('integration.choices_saved', a.projectId)).toBe(before);
    expect(await accountOf(a.projectId)).toBe('ads@example.test');
    expect(await accountOf(b.projectId)).toBe('ads@example.test');
  });
});

describe('PUT /m/v1/lead-forms/:id/mapping', () => {
  const path = (id: string) => `/lead-forms/${id}/mapping`;
  const mapping = { full_name: 'name', mobile: 'phone' };

  it('saves the mapping, with one audit row', async () => {
    const { a } = world;
    for (const who of EVERYONE) {
      const before = await audits('form.mapping_saved', a.projectId);
      const res = await phone(who, 'PUT', path(forms.a), { projectId: a.projectId, mapping });
      expect(res.statusCode, `${who} ${res.body}`).toBe(200);
      expect(await audits('form.mapping_saved', a.projectId)).toBe(before + 1);
      expect(await mappingOf(forms.a)).toEqual(mapping);
    }
  });

  it('a form of another client project is 404 and nothing is written', async () => {
    const { a, b } = world;
    const before = [
      await audits('form.mapping_saved', a.projectId),
      await audits('form.mapping_saved', b.projectId),
    ];
    for (const [who, id, projectId] of [
      ['superAdmin', forms.b, a.projectId],
      ['manager', forms.b, a.projectId],
      ['client', forms.b, a.projectId],
      ['client', forms.b, b.projectId],
      ['otherClient', forms.a, a.projectId],
    ] as const) {
      const res = await phone(who, 'PUT', path(id), { projectId, mapping });
      expect(res.statusCode, `${who} ${projectId === a.projectId ? 'A' : 'B'}`).toBe(404);
    }
    expect(await mappingOf(forms.a)).toEqual({ full_name: 'name' });
    expect(await mappingOf(forms.b)).toEqual({ full_name: 'name' });
    expect([
      await audits('form.mapping_saved', a.projectId),
      await audits('form.mapping_saved', b.projectId),
    ]).toEqual(before);
  });
});
