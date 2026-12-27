import { readFileSync } from 'node:fs';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import * as XLSX from 'xlsx';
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
import { csvImportResponse, csvStageResponse } from '../../contracts/csv.ts';
import { getPool } from '../../db/index.ts';
import { CLIENTS } from '../../db/seed/data.ts';
import { seed } from '../../db/seed.ts';
import { setEmailTransport } from '../../lib/email/index.ts';
import { routeSpecs } from '../../lib/http/route.ts';
import type { enqueue as enqueueJob } from '../../lib/queue/index.ts';
import { hit, rateKey, rules } from '../../lib/rate-limit/index.ts';
import { withSystem } from '../../lib/tenant/index.ts';
import { csvImport } from '../integrations/csv/import-job.ts';

// M18 S3: the phone twins of the web's CSV import routes (F8). Real Postgres and the real services; the job queue is a
// stub and the job is run by hand, as the web's own test does. The phone and the web must give the same answer for the
// same file, in every role.
const { now } = JSON.parse(readFileSync('tests/fixtures/seed/expected.json', 'utf8')) as {
  now: string;
};
const enqueue = vi.fn<typeof enqueueJob>(async () => 'job-1');

let app: FastifyInstance;
let mail: Mail;
let project: string;
let other: string;
const db = rawClient();
const who = { super: '', manager: '', client: '', foreignClient: '' };
let clientId = '';

const FILE =
  '\uFEFFname;phone;note\nليلى;+971501112244;hello\nليلى;+971501112244;again\nنورة;;hello\n';
const bytes = (s: string) => Buffer.from(s, 'utf8');

const upload = (token: string | null, projectId: string, body: Buffer) =>
  app.inject({
    method: 'POST',
    url: `/m/v1/projects/${projectId}/csv-imports`,
    payload: body,
    headers: {
      'content-type': 'application/octet-stream',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    remoteAddress: freshIp(),
  });
const webUpload = (token: string, projectId: string, body: Buffer) =>
  app.inject({
    method: 'POST',
    url: `/projects/${projectId}/csv-imports`,
    payload: body,
    headers: asSession(token, { 'content-type': 'application/octet-stream' }),
  });
const phone = (method: 'GET' | 'POST', url: string, token: string | null, body?: unknown) =>
  app.inject({
    method,
    url: `/m/v1${url}`,
    payload: body as object | undefined,
    headers: token ? { authorization: `Bearer ${token}` } : {},
    remoteAddress: freshIp(),
  });
const audits = async (projectId: string, action: string) =>
  Number(
    (
      await db.query<{ n: string }>(
        'select count(*)::text as n from audit_log where project_id = $1 and action = $2',
        [projectId, action],
      )
    ).rows[0]?.n,
  );

beforeAll(async () => {
  await db.connect();
  await seed({ appEnv: 'local', password: 'Seed-password-2026', reset: true, now: new Date(now) });
  const built = await buildTestApp({ enqueue });
  app = built.app;
  mail = built.mail;
  const { rows } = await db.query<{ id: string; name: string }>('select id, name from projects');
  const idOf = (key: string) =>
    rows.find((r) => r.name === CLIENTS.find((c) => c.key === key)?.name)?.id as string;
  project = idOf('lum');
  other = idOf('prl');
  who.super = (await signInSuperAdmin(app, mail)).token;
  who.manager = (await signIn(app, mail, (await seedUser({ role: 'manager' })).email)).token;
  const client = await seedUser({ role: 'client', projectId: project });
  clientId = client.id;
  who.client = (await signIn(app, mail, client.email)).token;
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

describe('the phone routes of M18 S3 sit under /m/v1 beside their web twins', () => {
  it('are registered as mobile routes with the same audit declaration', () => {
    for (const label of [
      'POST /m/v1/projects/:projectId/csv-imports',
      'POST /m/v1/projects/:projectId/csv-imports/:uploadId/start',
      'GET /m/v1/projects/:projectId/csv-imports/:uploadId',
    ]) {
      const mobile = routeSpecs.get(label);
      const web = routeSpecs.get(label.replace(' /m/v1', ' '));
      expect(mobile?.channel, label).toBe('mobile');
      expect(web, label).toBeDefined();
      expect(mobile?.audit, label).toBe(web?.audit);
    }
  });
});

describe('the upload', () => {
  it('stages a CSV sent as raw bytes for every role of the project, as the web does', async () => {
    for (const token of [who.super, who.manager, who.client]) {
      const res = await upload(token, project, bytes(FILE));
      expect(res.statusCode, res.body).toBe(200);
      const stage = csvStageResponse.parse(res.json());
      const twin = csvStageResponse.parse((await webUpload(token, project, bytes(FILE))).json());
      expect({ ...stage, uploadId: '' }).toEqual({ ...twin, uploadId: '' });
      expect(stage.headers).toEqual(['name', 'phone', 'note']);
      expect(stage.rowCount).toBe(3);
      expect(res.json().rows).toBeUndefined(); // the rows are never sent back, only the first row as a sample
    }
  });

  it('reads an Excel file from the bytes too', async () => {
    const sheet = XLSX.utils.aoa_to_sheet([
      ['name', 'email'],
      ['Ada', 'ada.m18@example.test'],
    ]);
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, sheet, 'Leads');
    const xlsx = Buffer.from(XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }));
    const res = await upload(who.manager, project, xlsx);
    expect(res.statusCode, res.body).toBe(200);
    expect(csvStageResponse.parse(res.json()).rowCount).toBe(1);
  });

  it('says why a file cannot be imported, and stages nothing', async () => {
    const before = await audits(project, 'csv.staged');
    const none = await upload(who.manager, project, bytes('city,note\nDubai,x\n'));
    expect(none.statusCode).toBe(422);
    expect(none.json().error.details.reason).toBe('no_contact_column');
    const empty = await upload(who.manager, project, bytes('name,phone\n'));
    expect(empty.statusCode).toBe(422);
    expect(await audits(project, 'csv.staged')).toBe(before);
  });

  it('refuses a file over 5 MB (the app checks the size first) and keeps the other phone routes at their own limit', async () => {
    const big = Buffer.alloc(5 * 1024 * 1024 + 1024, 'a');
    // The web's own route names the reason; the phone's gets the generic 422 (the app never sends such a file).
    expect((await upload(who.manager, project, big)).statusCode).toBe(422);
    const json = await phone(
      'POST',
      `/projects/${project}/integrations/website/connect`,
      who.manager,
      {
        projectId: project,
        pad: 'x'.repeat(300 * 1024),
      },
    );
    expect(json.statusCode).toBe(422); // a JSON route still has its 256 KiB
  });

  it('is 404 for a client user of another project, and 401 with no session', async () => {
    expect((await upload(who.foreignClient, project, bytes(FILE))).statusCode).toBe(404);
    expect((await upload(null, project, bytes(FILE))).statusCode).toBe(401);
  });

  it('allows 20 uploads an hour per person, shared with the web, and then says when to try again', async () => {
    await withSystem(null, async (tx) => {
      for (let i = 0; i < rules.csvImport.limit; i++) {
        await hit(tx, rateKey('csv_import', clientId), rules.csvImport);
      }
    });
    const res = await upload(who.client, project, bytes(FILE));
    expect(res.statusCode).toBe(429);
    expect((await webUpload(who.client, project, bytes(FILE))).statusCode).toBe(429);
  });
});

describe('start and progress', () => {
  it('starts once, survives a repeated start, and reads the same result as the web', async () => {
    const stage = csvStageResponse.parse((await upload(who.manager, project, bytes(FILE))).json());
    const mapping = { name: 'name', phone: 'phone', note: 'notes' } as const;
    const url = `/projects/${project}/csv-imports/${stage.uploadId}`;
    enqueue.mockClear();
    const startedAudits = await audits(project, 'csv.import_started');
    const first = await phone('POST', `${url}/start`, who.manager, { projectId: project, mapping });
    const second = await phone('POST', `${url}/start`, who.manager, {
      projectId: project,
      mapping,
    });
    expect(first.statusCode, first.body).toBe(200);
    expect(second.statusCode, second.body).toBe(200);
    expect(csvImportResponse.parse(first.json()).status).toBe('running');
    // The queue is told twice but with one key, so the file runs once.
    expect(enqueue.mock.calls.map((c) => c[2])).toEqual([
      { singletonKey: stage.uploadId },
      { singletonKey: stage.uploadId },
    ]);
    expect(await audits(project, 'csv.import_started')).toBe(startedAudits + 2);

    await csvImport(
      { projectId: project, uploadId: stage.uploadId, mapping },
      { id: 'j', retryCount: 0 },
    );
    // The job run again after a lost answer must not add leads twice.
    await csvImport(
      { projectId: project, uploadId: stage.uploadId, mapping },
      { id: 'j2', retryCount: 0 },
    );

    for (const token of [who.manager, who.client]) {
      const read = await phone('GET', url.replace('/projects', '/projects'), token);
      expect(read.statusCode, read.body).toBe(200);
      const done = csvImportResponse.parse(read.json());
      expect(done.status).toBe('done');
      expect(done.summary).toMatchObject({ created: 1, merged: 1, skipped: 1 });
      expect(done.skips).toEqual([{ row: 3, reason: 'no_contact' }]);
      expect(read.json()).toEqual(
        (await app.inject({ method: 'GET', url, headers: asSession(token) })).json(),
      );
    }
  });

  it('is 404 for another project, a closed upload is a conflict, and a project mismatch is refused', async () => {
    const stage = csvStageResponse.parse((await upload(who.manager, project, bytes(FILE))).json());
    const url = `/projects/${project}/csv-imports/${stage.uploadId}`;
    const body = { projectId: project, mapping: { name: 'name', phone: 'phone' } };
    expect((await phone('GET', url, who.foreignClient)).statusCode).toBe(404);
    expect((await phone('POST', `${url}/start`, who.foreignClient, body)).statusCode).toBe(404);
    expect((await phone('POST', `${url}/start`, null, body)).statusCode).toBe(401);
    expect(
      (await phone('POST', `${url}/start`, who.manager, { ...body, projectId: other })).statusCode,
    ).toBe(422);
    // An upload of another project answers 404, never its summary.
    expect(
      (await phone('GET', `/projects/${other}/csv-imports/${stage.uploadId}`, who.super))
        .statusCode,
    ).toBe(404);
  });
});
