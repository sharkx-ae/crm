import { readFileSync } from 'node:fs';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { rawClient } from '../../../tests/helpers/db.ts';
import {
  asSession,
  buildTestApp,
  freshIp,
  type Mail,
  seedUser,
  signIn,
  signInSuperAdmin,
} from '../../../tests/helpers/http.ts';
import { formSnippetResponse } from '../../contracts/forms.ts';
import {
  connectionsResponse,
  disconnectResponse,
  hubResponse,
  startConnectResponse,
} from '../../contracts/hub.ts';
import { waNumberDeleteCounts, waNumbersResponse } from '../../contracts/whatsapp.ts';
import { getPool } from '../../db/index.ts';
import { CLIENTS } from '../../db/seed/data.ts';
import { seed } from '../../db/seed.ts';
import { setEmailTransport } from '../../lib/email/index.ts';
import { routeSpecs } from '../../lib/http/route.ts';

// M16 S1: the phone twins of the integrations hub, the Connections list and the WhatsApp number routes. Real Postgres and
// the real services. For every role the phone answers what the web answers, and writes the same audit rows.
const { now } = JSON.parse(readFileSync('tests/fixtures/seed/expected.json', 'utf8')) as {
  now: string;
};

let app: FastifyInstance;
let mail: Mail;
let project: string;
let other: string;
const db = rawClient();
const who = { super: '', manager: '', client: '', foreignClient: '' };

const phone = (
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  url: string,
  token: string | null,
  body?: unknown,
) =>
  app.inject({
    method,
    url: `/m/v1${url}`,
    payload: body as object | undefined,
    headers: token ? { authorization: `Bearer ${token}` } : {},
    remoteAddress: freshIp(),
  });
const web = (method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, token: string, body?: unknown) =>
  app.inject({ method, url, payload: body as object | undefined, headers: asSession(token) });

const auditCount = async (projectId: string, action: string) =>
  Number(
    (
      await db.query<{ n: string }>(
        'select count(*)::text as n from audit_log where project_id = $1 and action = $2',
        [projectId, action],
      )
    ).rows[0]?.n,
  );
const numbersOf = async (projectId: string) =>
  (
    await db.query<{ id: string; health: string }>(
      'select id, health from wa_numbers where project_id = $1 order by created_at, id',
      [projectId],
    )
  ).rows;

beforeAll(async () => {
  await db.connect();
  await seed({ appEnv: 'local', password: 'Seed-password-2026', reset: true, now: new Date(now) });
  const built = await buildTestApp();
  app = built.app;
  mail = built.mail;
  const { rows } = await db.query<{ id: string; name: string }>('select id, name from projects');
  const idOf = (key: string) =>
    rows.find((r) => r.name === CLIENTS.find((c) => c.key === key)?.name)?.id as string;
  project = idOf('lum');
  other = idOf('prl');
  who.super = (await signInSuperAdmin(app, mail)).token;
  who.manager = (await signIn(app, mail, (await seedUser({ role: 'manager' })).email)).token;
  who.client = (
    await signIn(app, mail, (await seedUser({ role: 'client', projectId: project })).email)
  ).token;
  who.foreignClient = (
    await signIn(app, mail, (await seedUser({ role: 'client', projectId: other })).email)
  ).token;
});

afterAll(async () => {
  await app.close();
  await db.end();
  setEmailTransport(undefined);
  await getPool().end();
});

describe('the phone routes of M16 S1 sit under /m/v1 beside their web twins', () => {
  it('are registered as mobile routes', () => {
    for (const label of [
      'GET /m/v1/projects/:projectId/integrations',
      'GET /m/v1/connections',
      'POST /m/v1/projects/:projectId/integrations/:platform/disconnect',
      'GET /m/v1/projects/:projectId/whatsapp/numbers',
      'GET /m/v1/projects/:projectId/whatsapp/numbers/:numberId/delete-counts',
      'DELETE /m/v1/projects/:projectId/whatsapp/numbers/:numberId',
    ]) {
      expect(routeSpecs.get(label)?.channel, label).toBe('mobile');
      expect(routeSpecs.has(label.replace(' /m/v1', ' ')), label).toBe(true);
    }
  });
});

describe('GET /m/v1/projects/:projectId/integrations', () => {
  it('gives every role of the project the cards the web gives, in the web order', async () => {
    for (const token of [who.super, who.manager, who.client]) {
      const res = await phone('GET', `/projects/${project}/integrations`, token);
      expect(res.statusCode, res.body).toBe(200);
      const body = hubResponse.parse(res.json());
      expect(body.cards.length).toBeGreaterThanOrEqual(8);
      expect(body).toEqual((await web('GET', `/projects/${project}/integrations`, token)).json());
    }
  });

  it('is 404 for a client user of another project and 401 with no session', async () => {
    expect(
      (await phone('GET', `/projects/${project}/integrations`, who.foreignClient)).statusCode,
    ).toBe(404);
    expect((await phone('GET', `/projects/${project}/integrations`, null)).statusCode).toBe(401);
  });
});

describe('GET /m/v1/connections (staff)', () => {
  it('lists what needs attention, or everything, as the web does', async () => {
    for (const token of [who.super, who.manager]) {
      for (const attention of ['needs', 'all']) {
        const res = await phone('GET', `/connections?attention=${attention}`, token);
        expect(res.statusCode, res.body).toBe(200);
        const body = connectionsResponse.parse(res.json());
        expect(body).toEqual(
          (await web('GET', `/connections?attention=${attention}`, token)).json(),
        );
        if (attention === 'needs') {
          expect(body.rows.every((r) => ['broken', 'needs_attention'].includes(r.status))).toBe(
            true,
          );
        }
      }
    }
    const all = connectionsResponse.parse(
      (await phone('GET', '/connections?attention=all', who.super)).json(),
    );
    expect(new Set(all.rows.map((r) => r.projectId)).size).toBeGreaterThan(1);
  });

  it('is 403 for a client user, whichever project it belongs to', async () => {
    for (const token of [who.client, who.foreignClient]) {
      expect((await phone('GET', '/connections', token)).statusCode).toBe(403);
      expect((await web('GET', '/connections', token)).statusCode).toBe(403);
    }
  });
});

describe('WhatsApp numbers', () => {
  it('lists the numbers of the project as the web does, and 404s a foreign project', async () => {
    for (const token of [who.super, who.manager, who.client]) {
      const res = await phone('GET', `/projects/${project}/whatsapp/numbers`, token);
      expect(res.statusCode, res.body).toBe(200);
      const body = waNumbersResponse.parse(res.json());
      expect(body.numbers.length).toBeGreaterThan(0);
      expect(body).toEqual(
        (await web('GET', `/projects/${project}/whatsapp/numbers`, token)).json(),
      );
    }
    expect(
      (await phone('GET', `/projects/${project}/whatsapp/numbers`, who.foreignClient)).statusCode,
    ).toBe(404);
  });

  it('shows the counts of a delete to staff only, and the api answers 403 to a client user', async () => {
    const [first] = await numbersOf(project);
    const url = `/projects/${project}/whatsapp/numbers/${first?.id}/delete-counts`;
    for (const token of [who.super, who.manager]) {
      const res = await phone('GET', url, token);
      expect(res.statusCode, res.body).toBe(200);
      expect(waNumberDeleteCounts.parse(res.json())).toEqual((await web('GET', url, token)).json());
    }
    expect((await phone('GET', url, who.client)).statusCode).toBe(403);
    expect((await phone('GET', url, who.foreignClient)).statusCode).toBe(404);
  });

  it('a client user can disconnect a number, with one audit row, and the leads stay', async () => {
    const [first] = await numbersOf(project);
    const leadsBefore = Number(
      (
        await db.query<{ n: string }>('select count(*)::text n from leads where project_id=$1', [
          project,
        ])
      ).rows[0]?.n,
    );
    const before = await auditCount(project, 'integration.disconnected');
    const res = await phone(
      'POST',
      `/projects/${project}/integrations/whatsapp/disconnect`,
      who.client,
      { projectId: project, numberId: first?.id },
    );
    expect(res.statusCode, res.body).toBe(200);
    expect(disconnectResponse.parse(res.json())).toMatchObject({ ok: true, numbers: 1 });
    expect(await auditCount(project, 'integration.disconnected')).toBe(before + 1);
    expect((await numbersOf(project)).find((n) => n.id === first?.id)?.health).not.toBe(
      'connected',
    );
    const leadsAfter = Number(
      (
        await db.query<{ n: string }>('select count(*)::text n from leads where project_id=$1', [
          project,
        ])
      ).rows[0]?.n,
    );
    expect(leadsAfter).toBe(leadsBefore);
    // the same call again is quiet: nothing more is marked
    const again = await phone(
      'POST',
      `/projects/${project}/integrations/whatsapp/disconnect`,
      who.client,
      { projectId: project, numberId: first?.id },
    );
    expect(again.statusCode).toBe(200);
    expect(again.json().numbers).toBe(0);
  });

  it('refuses a disconnect for another project, a body for a different project, and a missing session', async () => {
    const [first] = await numbersOf(project);
    const url = `/projects/${project}/integrations/whatsapp/disconnect`;
    const body = { projectId: project, numberId: first?.id };
    expect((await phone('POST', url, who.foreignClient, body)).statusCode).toBe(404);
    expect((await phone('POST', url, null, body)).statusCode).toBe(401);
    expect((await phone('POST', url, who.manager, { ...body, projectId: other })).statusCode).toBe(
      422,
    );
  });

  it('disconnects a platform that is not connected without error and without a number id (web parity)', async () => {
    const url = `/projects/${project}/integrations/meta/disconnect`;
    const body = { projectId: project };
    const fromPhone = await phone('POST', url, who.manager, body);
    const fromWeb = await web('POST', url, who.manager, body);
    expect(fromPhone.statusCode).toBe(fromWeb.statusCode);
    expect(fromPhone.json()).toEqual(fromWeb.json());
  });

  it('deletes a number for staff with one audit row, refuses a client user, and is 404 the second time', async () => {
    const numbers = await numbersOf(project);
    const last = numbers[numbers.length - 1];
    const url = `/projects/${project}/whatsapp/numbers/${last?.id}`;
    expect((await phone('DELETE', url, who.client)).statusCode).toBe(403);
    expect((await numbersOf(project)).length).toBe(numbers.length);
    const before = await auditCount(project, 'wa_number.deleted');
    const res = await phone('DELETE', url, who.manager);
    expect(res.statusCode, res.body).toBe(200);
    expect(waNumberDeleteCounts.parse(res.json())).toBeDefined();
    expect(await auditCount(project, 'wa_number.deleted')).toBe(before + 1);
    expect((await numbersOf(project)).some((n) => n.id === last?.id)).toBe(false);
    expect((await phone('DELETE', url, who.manager)).statusCode).toBe(404);
  });
});

describe('M16 S4: the website form through the phone', () => {
  const connect = (platform: string, token: string | null, projectId = project) =>
    phone('POST', `/projects/${projectId}/integrations/${platform}/connect`, token, { projectId });

  it('are registered as mobile routes with their web twins', () => {
    for (const label of [
      'POST /m/v1/projects/:projectId/integrations/:platform/connect',
      'PUT /m/v1/projects/:projectId/forms/origins',
      'POST /m/v1/projects/:projectId/forms/rotate',
    ]) {
      expect(routeSpecs.get(label)?.channel, label).toBe('mobile');
      expect(routeSpecs.has(label.replace(' /m/v1', ' ')), label).toBe(true);
    }
  });

  it('starts the website form for every role of the project with the web\'s key and addresses', async () => {
    for (const token of [who.super, who.manager, who.client]) {
      const res = await connect('website', token);
      expect(res.statusCode, res.body).toBe(200);
      const body = startConnectResponse.parse(res.json());
      expect(body.snippet?.key).toBeTruthy();
      const twin = await web('POST', `/projects/${project}/integrations/website/connect`, token, {
        projectId: project,
      });
      expect(body.snippet).toEqual(twin.json().snippet);
    }
  });

  it('refuses the sign-in connectors from the phone until M16 S2 is approved, and starts nothing', async () => {
    const before = await auditCount(project, 'integration.connect_started');
    for (const platform of ['meta', 'google', 'tiktok', 'linkedin', 'snapchat']) {
      const res = await connect(platform, who.manager);
      expect(res.statusCode, platform).toBe(422);
      expect(res.body).not.toContain('oauth');
    }
    expect(await auditCount(project, 'integration.connect_started')).toBe(before);
  });

  it('is 404 for a client user of another project and 401 with no session', async () => {
    expect((await connect('website', who.foreignClient)).statusCode).toBe(404);
    expect((await connect('website', null)).statusCode).toBe(401);
  });

  it('saves the site addresses as the web does, with one audit row, and keeps the key', async () => {
    const key = startConnectResponse.parse((await connect('website', who.manager)).json()).snippet
      ?.key;
    const url = `/projects/${project}/forms/origins`;
    const body = { projectId: project, origins: ['https://a.example', 'https://b.example'] };
    const before = await auditCount(project, 'form.origins_saved');
    const res = await phone('PUT', url, who.client, body);
    expect(res.statusCode, res.body).toBe(200);
    const saved = formSnippetResponse.parse(res.json());
    expect(saved.origins).toEqual(body.origins);
    expect(saved.key).toBe(key);
    expect(await auditCount(project, 'form.origins_saved')).toBe(before + 1);
    expect((await web('PUT', url, who.client, body)).json()).toEqual(saved);
  });

  it('refuses an address that is not an origin, none at all, and another project', async () => {
    const url = `/projects/${project}/forms/origins`;
    expect(
      (await phone('PUT', url, who.manager, { projectId: project, origins: ['https://a.example/x'] }))
        .statusCode,
    ).toBe(422);
    expect((await phone('PUT', url, who.manager, { projectId: project, origins: [] })).statusCode).toBe(
      422,
    );
    expect(
      (await phone('PUT', url, who.foreignClient, { projectId: project, origins: ['https://a.example'] }))
        .statusCode,
    ).toBe(404);
    expect(
      (await phone('PUT', url, who.manager, { projectId: other, origins: ['https://a.example'] }))
        .statusCode,
    ).toBe(422);
  });

  it('makes a new key, audits it once, and the old key is gone', async () => {
    const old = startConnectResponse.parse((await connect('website', who.manager)).json()).snippet
      ?.key;
    const url = `/projects/${project}/forms/rotate`;
    const before = await auditCount(project, 'form.key_rotated');
    const res = await phone('POST', url, who.client, { projectId: project });
    expect(res.statusCode, res.body).toBe(200);
    const next = formSnippetResponse.parse(res.json());
    expect(next.key).not.toBe(old);
    expect(await auditCount(project, 'form.key_rotated')).toBe(before + 1);
    const again = startConnectResponse.parse((await connect('website', who.manager)).json());
    expect(again.snippet?.key).toBe(next.key);
    expect((await phone('POST', url, who.foreignClient, { projectId: project })).statusCode).toBe(404);
    expect((await phone('POST', url, null, { projectId: project })).statusCode).toBe(401);
  });
});
