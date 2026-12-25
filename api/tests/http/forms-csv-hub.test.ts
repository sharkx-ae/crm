import { randomUUID } from 'node:crypto';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import * as XLSX from 'xlsx';
import { buildApp } from '../../src/app.ts';
import { clientNotificationKinds } from '../../src/contracts/common.ts';
import { getPool } from '../../src/db/index.ts';
import * as s from '../../src/db/schema/index.ts';
import { sha256 } from '../../src/lib/crypto/index.ts';
import { memoryTransport, setEmailTransport } from '../../src/lib/email/index.ts';
import type { enqueue as enqueueJob } from '../../src/lib/queue/index.ts';
import { withSystem } from '../../src/lib/tenant/index.ts';
import { csvImport } from '../../src/modules/integrations/csv/import-job.ts';
import { csvImports } from '../../src/modules/integrations/csv/schema.ts';
import { rawClient, seedWorld, type World } from '../helpers/db.ts';
import { testEnv } from '../helpers/env.ts';
import { asSession, freshIp, internal, seedUser, signIn } from '../helpers/http.ts';

const raw = rawClient();
const mail = memoryTransport();
const enqueue = vi.fn<typeof enqueueJob>(async () => 'job-1');
let app: FastifyInstance;
let w: World;
let manager: string;
let client: string;
let clientId: string;

beforeAll(async () => {
  await raw.connect();
  setEmailTransport(mail);
  app = await buildApp(testEnv(), { enqueue });
  await app.ready();
  w = await seedWorld();
  const staff = await seedUser({ role: 'manager' });
  manager = (await signIn(app, mail, staff.email)).token;
  const member = await seedUser({ role: 'client', projectId: w.a.projectId });
  clientId = member.id;
  client = (await signIn(app, mail, member.email)).token;
});

afterAll(async () => {
  await app.close();
  await raw.end();
  await getPool().end();
});

const postForm = (key: string, body: Record<string, string>, headers: Record<string, string>) =>
  app.inject({
    method: 'POST',
    url: `/forms/${key}`,
    payload: body,
    headers: { 'content-type': 'application/json', ...headers },
  });

describe('website form', () => {
  it('stores a lead with attribution, and a second identical post does not', async () => {
    const start = await app.inject({
      method: 'POST',
      url: `/projects/${w.a.projectId}/integrations/website/connect`,
      payload: { projectId: w.a.projectId },
      headers: asSession(manager),
    });
    expect(start.statusCode).toBe(200);
    const started = start.json();
    const key = started.snippet.key as string;
    const saved = await app.inject({
      method: 'PUT',
      url: `/projects/${w.a.projectId}/forms/origins`,
      payload: { projectId: w.a.projectId, origins: ['http://clinic.test'] },
      headers: asSession(manager),
    });
    expect(saved.statusCode).toBe(200);

    await app.inject({
      method: 'PUT',
      url: `/lead-forms/${started.snippet.formId}/mapping`,
      payload: {
        projectId: w.a.projectId,
        mapping: { name: 'name', phone: 'phone' },
      },
      headers: asSession(manager),
    });

    const body = {
      name: 'Ada',
      phone: '+971501110000',
      utm_source: 'ad',
      gclid: 'g1',
      fbclid: 'f1',
    };
    const headers = internal({ origin: 'http://clinic.test', 'x-client-ip': freshIp() });
    const first = await postForm(key, body, headers);
    const second = await postForm(key, body, headers);
    expect(first.json()).toEqual({ ok: true });
    expect(second.json()).toEqual({ ok: true });

    const leads = await withSystem(w.a.projectId, (tx) =>
      tx
        .select()
        .from(s.leads)
        .where(eq(s.leads.externalId, sha256(JSON.stringify(body)))),
    );
    expect(leads).toHaveLength(1);
    expect(leads[0]?.source).toBe('website');
    expect(leads[0]?.attribution).toMatchObject({ utm_source: 'ad', gclid: 'g1', fbclid: 'f1' });
  });

  it('stores a website lead from a contact form payload that carries no form id', async () => {
    const start = await app.inject({
      method: 'POST',
      url: `/projects/${w.a.projectId}/integrations/website/connect`,
      payload: { projectId: w.a.projectId },
      headers: asSession(manager),
    });
    const key = start.json().snippet.key as string;
    const saved = await app.inject({
      method: 'PUT',
      url: `/projects/${w.a.projectId}/forms/origins`,
      payload: { projectId: w.a.projectId, origins: ['http://clinic.test'] },
      headers: asSession(manager),
    });
    expect(saved.statusCode).toBe(200);
    const body = {
      name: 'Ada',
      email: 'ada@clinic.test',
      utm_source: 'ad',
      gclid: 'g1',
      fbclid: 'f1',
    };
    const res = await postForm(
      key,
      body,
      internal({ origin: 'http://clinic.test', 'x-client-ip': freshIp() }),
    );
    expect(res.json()).toEqual({ ok: true });
    const leads = await withSystem(w.a.projectId, (tx) =>
      tx
        .select()
        .from(s.leads)
        .where(eq(s.leads.externalId, sha256(JSON.stringify(body)))),
    );
    expect(leads).toHaveLength(1);
    expect(leads[0]?.source).toBe('website');
  });

  it('keeps a real company_website and drops only the snippet honeypot', async () => {
    const start = await app.inject({
      method: 'POST',
      url: `/projects/${w.a.projectId}/integrations/website/connect`,
      payload: { projectId: w.a.projectId },
      headers: asSession(manager),
    });
    const key = start.json().snippet.key as string;
    const real = {
      name: 'Ada',
      email: 'ada-site@clinic.test',
      company_website: 'https://ada.example',
    };
    const kept = await postForm(
      key,
      real,
      internal({ origin: 'http://clinic.test', 'x-client-ip': freshIp() }),
    );
    expect(kept.json()).toEqual({ ok: true });
    const leads = await withSystem(w.a.projectId, (tx) =>
      tx
        .select()
        .from(s.leads)
        .where(eq(s.leads.externalId, sha256(JSON.stringify(real)))),
    );
    expect(leads).toHaveLength(1);
    expect(leads[0]?.answers).toMatchObject({ company_website: 'https://ada.example' });
    const hubRow = await withSystem(w.a.projectId, (tx) =>
      tx
        .select({ lastDataAt: s.integrations.lastDataAt })
        .from(s.integrations)
        .where(eq(s.integrations.platform, 'website')),
    );
    expect(hubRow[0]?.lastDataAt).toBeInstanceOf(Date);

    const before = await withSystem(w.a.projectId, (tx) =>
      tx.select({ id: s.leads.id }).from(s.leads),
    );
    const headers = internal({ origin: 'http://other.test', 'x-client-ip': freshIp() });
    expect(
      (
        await postForm(
          key,
          { name: 'Spam', sharkx_hp: 'http://spam.example' },
          { ...headers, origin: 'http://clinic.test' },
        )
      ).json(),
    ).toEqual({ ok: true });
    expect((await postForm(key, { name: 'Y' }, headers)).statusCode).toBe(200);
    expect((await postForm('no-such-key', { name: 'Z' }, headers)).statusCode).toBe(200);
    const direct = await app.inject({
      method: 'POST',
      url: `/forms/${key}`,
      payload: { name: 'No token' },
    });
    expect(direct.statusCode).toBe(404);
    const after = await withSystem(w.a.projectId, (tx) =>
      tx.select({ id: s.leads.id }).from(s.leads),
    );
    expect(after).toHaveLength(before.length);
  });

  it('the 31st post from one address stores nothing', async () => {
    // The limiter is a fixed window and allows a second burst across the boundary. Stay inside one window.
    const remain = 60_000 - (Date.now() % 60_000);
    if (remain < 15_000) await new Promise((resolve) => setTimeout(resolve, remain + 50));
    const start = await app.inject({
      method: 'POST',
      url: `/projects/${w.b.projectId}/integrations/website/connect`,
      payload: { projectId: w.b.projectId },
      headers: asSession(manager),
    });
    const key = start.json().snippet.key as string;
    await app.inject({
      method: 'PUT',
      url: `/projects/${w.b.projectId}/forms/origins`,
      payload: { projectId: w.b.projectId, origins: ['http://burst.test'] },
      headers: asSession(manager),
    });
    const ip = freshIp();
    const headers = internal({ origin: 'http://burst.test', 'x-client-ip': ip });
    for (let i = 0; i < 30; i++) {
      const res = await postForm(
        key,
        { name: `n${i}`, phone: `+97150${String(1000000 + i)}` },
        headers,
      );
      expect(res.json()).toEqual({ ok: true });
    }
    const before = await withSystem(w.b.projectId, (tx) =>
      tx.select({ id: s.leads.id }).from(s.leads),
    );
    await postForm(key, { name: 'over', phone: '+971509999999' }, headers);
    const after = await withSystem(w.b.projectId, (tx) =>
      tx.select({ id: s.leads.id }).from(s.leads),
    );
    expect(after).toHaveLength(before.length);
  });
});

describe('csv import', () => {
  it('refuses 10_001 rows before insert and imports the rest with one job key', async () => {
    const huge = [
      'name,phone',
      ...Array.from({ length: 10_001 }, (_, i) => `n${i},+97150111${String(i).padStart(4, '0')}`),
    ].join('\n');
    const refused = await app.inject({
      method: 'POST',
      url: `/projects/${w.a.projectId}/csv-imports`,
      payload: huge,
      headers: { ...asSession(manager), 'content-type': 'text/csv' },
    });
    expect(refused.statusCode).toBe(422);
    expect(refused.json().error.details.reason).toBe('too_many_rows');
    const stored = await withSystem(w.a.projectId, (tx) =>
      tx.select({ id: csvImports.id }).from(csvImports),
    );
    const before = stored.length;

    const file =
      '\uFEFFname;phone;note\nليلى;+971501112244;hello\nليلى;+971501112244;again\nنورة;;hello\n';
    enqueue.mockClear();
    const staged = await app.inject({
      method: 'POST',
      url: `/projects/${w.a.projectId}/csv-imports`,
      payload: file,
      headers: { ...asSession(manager), 'content-type': 'text/csv' },
    });
    expect(staged.statusCode).toBe(200);
    const stage = staged.json();
    expect(stage.headers).toEqual(['name', 'phone', 'note']);
    expect(stage.suggested.name).toBe('name');
    expect(stage.rowCount).toBe(3);

    const mapping = { name: 'name', phone: 'phone', note: 'notes' };
    const first = await app.inject({
      method: 'POST',
      url: `/projects/${w.a.projectId}/csv-imports/${stage.uploadId}/start`,
      payload: { projectId: w.a.projectId, mapping },
      headers: asSession(manager),
    });
    const second = await app.inject({
      method: 'POST',
      url: `/projects/${w.a.projectId}/csv-imports/${stage.uploadId}/start`,
      payload: { projectId: w.a.projectId, mapping },
      headers: asSession(manager),
    });
    expect(first.statusCode).toBe(200);
    expect(second.statusCode).toBe(200);
    expect(enqueue).toHaveBeenCalledTimes(2);
    expect(enqueue.mock.calls[0]?.[2]).toEqual({ singletonKey: stage.uploadId });
    expect(enqueue.mock.calls[1]?.[2]).toEqual({ singletonKey: stage.uploadId });

    await csvImport(
      { projectId: w.a.projectId, uploadId: stage.uploadId, mapping },
      { id: 'job', retryCount: 0 },
    );
    const summary = await app.inject({
      method: 'GET',
      url: `/projects/${w.a.projectId}/csv-imports/${stage.uploadId}`,
      headers: asSession(client),
    });
    expect(summary.statusCode).toBe(200);
    expect(summary.json().summary).toMatchObject({ created: 1, merged: 1, skipped: 1 });
    expect(JSON.stringify(summary.json())).not.toContain('ليلى');

    await withSystem(w.a.projectId, async (tx) => {
      await tx
        .update(csvImports)
        .set({ cursor: 0, status: 'running', finishedAt: null })
        .where(eq(csvImports.id, stage.uploadId));
    });
    const leadsBefore = await withSystem(w.a.projectId, (tx) =>
      tx.select({ id: s.leads.id }).from(s.leads),
    );
    await csvImport(
      { projectId: w.a.projectId, uploadId: stage.uploadId, mapping },
      { id: 'job-2', retryCount: 0 },
    );
    const leadsAfter = await withSystem(w.a.projectId, (tx) =>
      tx.select({ id: s.leads.id }).from(s.leads),
    );
    expect(leadsAfter).toHaveLength(leadsBefore.length);
    const again = await withSystem(w.a.projectId, (tx) => tx.select().from(csvImports));
    expect(again.length).toBe(before + 1);
  });

  it('lets a client of the project stage and start an import without receiving rows', async () => {
    const file = 'name,phone\nAda,+971501110001\nSECRET-ROW-CELL,+971501110002\n';
    const staged = await app.inject({
      method: 'POST',
      url: `/projects/${w.a.projectId}/csv-imports`,
      payload: file,
      headers: { ...asSession(client), 'content-type': 'text/csv' },
    });
    expect(staged.statusCode).toBe(200);
    const stage = staged.json();
    expect(stage.rowCount).toBe(2);
    expect(stage.rows).toBeUndefined();
    expect(JSON.stringify(stage)).not.toContain('SECRET-ROW-CELL');

    const started = await app.inject({
      method: 'POST',
      url: `/projects/${w.a.projectId}/csv-imports/${stage.uploadId}/start`,
      payload: { projectId: w.a.projectId, mapping: { name: 'name', phone: 'phone' } },
      headers: asSession(client),
    });
    expect(started.statusCode).toBe(200);
    expect(started.json().status).toBe('running');
    expect(started.json().rows).toBeUndefined();
    expect(JSON.stringify(started.json())).not.toContain('SECRET-ROW-CELL');

    const foreign = await app.inject({
      method: 'POST',
      url: `/projects/${w.b.projectId}/csv-imports`,
      payload: file,
      headers: { ...asSession(client), 'content-type': 'text/csv' },
    });
    expect(foreign.statusCode).toBe(404);
  });

  it('imports the template columns: first + last name, mobile first, title and company kept', async () => {
    const file = [
      'First Name,Last Name,Title,Email,Mobile,Phone,Corporate Phone,Company Name',
      'Chloé,Martin,Head of marketing,chloe.csv8@example.com,+971501239901,+97142345678,,Acme Clinics',
    ].join('\n');
    const staged = await app.inject({
      method: 'POST',
      url: `/projects/${w.a.projectId}/csv-imports`,
      payload: file,
      headers: { ...asSession(manager), 'content-type': 'text/csv' },
    });
    expect(staged.statusCode).toBe(200);
    const stage = staged.json();
    expect(stage.suggested).toMatchObject({ 'First Name': 'firstName', Mobile: 'mobile' });

    const mapping = stage.suggested;
    const started = await app.inject({
      method: 'POST',
      url: `/projects/${w.a.projectId}/csv-imports/${stage.uploadId}/start`,
      payload: { projectId: w.a.projectId, mapping },
      headers: asSession(manager),
    });
    expect(started.statusCode).toBe(200);
    await csvImport(
      { projectId: w.a.projectId, uploadId: stage.uploadId, mapping },
      { id: 'job-8', retryCount: 0 },
    );

    const [row] = await withSystem(w.a.projectId, (tx) =>
      tx
        .select({ name: s.contacts.name, phone: s.contacts.phoneE164, answers: s.leads.answers })
        .from(s.leads)
        .innerJoin(s.contacts, eq(s.contacts.id, s.leads.contactId))
        .where(eq(s.leads.externalId, `csv:${stage.uploadId}:1`)),
    );
    expect(row).toEqual({
      name: 'Chloé Martin',
      phone: '+971501239901',
      answers: {
        Title: 'Head of marketing',
        'Company Name': 'Acme Clinics',
        Phone: '+97142345678',
      },
    });
  });
});

describe('csv import of any file', () => {
  it('imports an Excel file that does not follow the template, keeping unknown columns on the lead', async () => {
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      book,
      XLSX.utils.aoa_to_sheet([
        ['Leads export'],
        [],
        ['CUSTOMER_NAME', 'Reach me', 'WhatsApp Number', 'Organization Name', 'Budget', ''],
        ['Rania Saleh', 'rania.xlsx@example.com', 971501239977, 'Saleh Group', 'AED 5k', 'note'],
      ]),
      'Sheet1',
    );
    const bytes = XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
    const staged = await app.inject({
      method: 'POST',
      url: `/projects/${w.a.projectId}/csv-imports`,
      payload: bytes,
      headers: { ...asSession(manager), 'content-type': 'application/octet-stream' },
    });
    expect(staged.statusCode).toBe(200);
    const stage = staged.json();
    // The title row above the header is skipped; the blank header gets a name.
    expect(stage.headers).toEqual([
      'CUSTOMER_NAME',
      'Reach me',
      'WhatsApp Number',
      'Organization Name',
      'Budget',
      'Column 6',
    ]);
    expect(stage.rowCount).toBe(1);
  });

  it('finds the columns of a messy sheet and creates the lead', async () => {
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      book,
      XLSX.utils.aoa_to_sheet([
        ['CUSTOMER_NAME', 'Reach me', 'WhatsApp Number', 'Organization Name', 'Budget', ''],
        ['Rania Saleh', 'rania.xlsx@example.com', 971501239977, 'Saleh Group', 'AED 5k', 'note'],
      ]),
      'Sheet1',
    );
    const bytes = XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
    const staged = await app.inject({
      method: 'POST',
      url: `/projects/${w.a.projectId}/csv-imports`,
      payload: bytes,
      headers: { ...asSession(manager), 'content-type': 'application/octet-stream' },
    });
    expect(staged.statusCode).toBe(200);
    const stage = staged.json();
    expect(stage.suggested).toEqual({
      CUSTOMER_NAME: 'name',
      'Reach me': 'email',
      'WhatsApp Number': 'mobile',
      'Organization Name': 'company',
      Budget: 'custom',
      'Column 6': 'custom',
    });
    const mapping = stage.suggested;
    await csvImport(
      { projectId: w.a.projectId, uploadId: stage.uploadId, mapping },
      { id: 'job-xlsx', retryCount: 0 },
    );
    const [row] = await withSystem(w.a.projectId, (tx) =>
      tx
        .select({
          name: s.contacts.name,
          phone: s.contacts.phoneE164,
          email: s.contacts.email,
          answers: s.leads.answers,
        })
        .from(s.leads)
        .innerJoin(s.contacts, eq(s.contacts.id, s.leads.contactId))
        .where(eq(s.leads.externalId, `csv:${stage.uploadId}:1`)),
    );
    expect(row).toEqual({
      name: 'Rania Saleh',
      phone: '+971501239977',
      email: 'rania.xlsx@example.com',
      answers: { 'Organization Name': 'Saleh Group', Budget: 'AED 5k', 'Column 6': 'note' },
    });
  });

  it('refuses a file with no email or phone column before storing anything', async () => {
    const count = async () =>
      (await withSystem(w.a.projectId, (tx) => tx.select({ id: csvImports.id }).from(csvImports)))
        .length;
    const before = await count();
    const refused = await app.inject({
      method: 'POST',
      url: `/projects/${w.a.projectId}/csv-imports`,
      payload: 'Name,City\nAda,Dubai\n',
      headers: { ...asSession(manager), 'content-type': 'text/csv' },
    });
    expect(refused.statusCode).toBe(422);
    expect(refused.json().error.details.reason).toBe('no_contact_column');
    expect(await count()).toBe(before);
  });
});

describe('hub and bell', () => {
  it('sorts broken first and keeps the WhatsApp badge on the registry', async () => {
    await withSystem(w.a.projectId, (tx) =>
      tx.insert(s.integrations).values({
        projectId: w.a.projectId,
        platform: 'tiktok',
        status: 'broken',
        mode: 'live',
      }),
    );
    await withSystem(w.a.projectId, (tx) =>
      tx
        .insert(s.integrations)
        .values({
          projectId: w.a.projectId,
          platform: 'whatsapp',
          status: 'connected',
          mode: 'live',
        })
        .onConflictDoNothing(),
    );
    const hub = await app.inject({
      method: 'GET',
      url: `/projects/${w.a.projectId}/integrations`,
      headers: asSession(manager),
    });
    expect(hub.statusCode).toBe(200);
    const cards = hub.json().cards as {
      platform: string;
      release: string;
      status: string;
      connectEnabled: boolean;
    }[];
    expect(cards[0]?.platform).toBe('tiktok');
    expect(cards[0]?.status).toBe('broken');
    expect(cards.find((c) => c.platform === 'website')?.release).toBe('live');
    expect(cards.find((c) => c.platform === 'whatsapp')?.release).toBe('fixture');
    expect(cards.find((c) => c.platform === 'tiktok')?.release).toBe('awaiting');
    expect(cards.find((c) => c.platform === 'tiktok')?.connectEnabled).toBe(false);

    const blocked = await app.inject({
      method: 'POST',
      url: `/projects/${w.a.projectId}/integrations/tiktok/connect`,
      payload: { projectId: w.a.projectId },
      headers: asSession(manager),
    });
    expect(blocked.statusCode).toBe(422);
    const tokens = await withSystem(w.a.projectId, (tx) =>
      tx
        .select({ id: s.integrationTokens.id, accountRef: s.integrationTokens.accountRef })
        .from(s.integrationTokens),
    );
    expect(tokens.every((t) => !t.accountRef.startsWith('tiktok'))).toBe(true);
  });

  it('shows a client its own task reminder (R16) and lets them mark only their own rows', async () => {
    const other = await seedUser({ role: 'manager' });
    await withSystem(w.a.projectId, async (tx) => {
      await tx.insert(s.notifications).values([
        { projectId: w.a.projectId, userId: clientId, kind: 'task_due', refId: randomUUID() },
        { projectId: w.a.projectId, userId: clientId, kind: 'new_lead', refId: w.a.leadId },
        { projectId: w.a.projectId, userId: other.id, kind: 'new_lead', refId: w.a.leadId },
      ]);
    });
    const list = await app.inject({
      method: 'GET',
      url: '/notifications',
      headers: asSession(client),
    });
    expect(list.statusCode).toBe(200);
    const kinds = (list.json().items as { kind: string }[]).map((i) => i.kind);
    expect(kinds).toContain('task_due');
    expect(kinds).toContain('new_lead');
    const pending = await withSystem(w.a.projectId, (tx) =>
      tx
        .select({ id: s.notifications.id })
        .from(s.notifications)
        .where(
          and(
            eq(s.notifications.userId, clientId),
            isNull(s.notifications.readAt),
            inArray(s.notifications.kind, [...clientNotificationKinds]),
          ),
        ),
    );
    const marked = await app.inject({
      method: 'POST',
      url: '/notifications/read',
      payload: {},
      headers: asSession(client),
    });
    expect(marked.statusCode).toBe(200);
    expect(marked.json().marked).toBe(pending.length);
    const untouched = await withSystem(w.a.projectId, (tx) =>
      tx
        .select({ readAt: s.notifications.readAt })
        .from(s.notifications)
        .where(eq(s.notifications.userId, other.id)),
    );
    expect(untouched.length).toBeGreaterThan(0);
    expect(untouched.every((row) => row.readAt === null)).toBe(true);
  });
});

describe('stages and the board', () => {
  it('moves leads on delete, refuses the last stage, and records two moves', async () => {
    const created = await app.inject({
      method: 'POST',
      url: `/projects/${w.a.projectId}/stages`,
      payload: { projectId: w.a.projectId, name: 'Visit' },
      headers: asSession(manager),
    });
    expect(created.statusCode).toBe(200);
    const visit = created.json().id as string;
    const moved = await app.inject({
      method: 'POST',
      url: `/projects/${w.a.projectId}/leads/${w.a.leadId}/stage`,
      payload: { projectId: w.a.projectId, stageId: visit },
      headers: asSession(manager),
    });
    expect(moved.statusCode).toBe(200);
    expect(moved.json().changed).toBe(true);
    const lead = await withSystem(w.a.projectId, (tx) =>
      tx
        .select({ status: s.leads.status, stageId: s.leads.stageId })
        .from(s.leads)
        .where(eq(s.leads.id, w.a.leadId)),
    );
    expect(lead[0]?.status).toBe('new');
    expect(lead[0]?.stageId).toBe(visit);

    const back = await app.inject({
      method: 'POST',
      url: `/projects/${w.a.projectId}/leads/${w.a.leadId}/stage`,
      payload: { projectId: w.a.projectId, stageId: w.a.stageId },
      headers: asSession(manager),
    });
    expect(back.json().changed).toBe(true);
    const events = await withSystem(w.a.projectId, (tx) =>
      tx
        .select({ data: s.leadEvents.data })
        .from(s.leadEvents)
        .where(eq(s.leadEvents.leadId, w.a.leadId)),
    );
    const changes = events.filter((e) => (e.data as { toStageId?: string }).toStageId);
    expect(changes).toHaveLength(2);
    const second = changes[1];
    expect(second && (second.data as { fromStageId: string }).fromStageId).toBe(visit);

    const onto = await app.inject({
      method: 'POST',
      url: `/projects/${w.a.projectId}/leads/${w.a.leadId}/stage`,
      payload: { projectId: w.a.projectId, stageId: visit },
      headers: asSession(manager),
    });
    expect(onto.json().changed).toBe(true);
    const removed = await app.inject({
      method: 'DELETE',
      url: `/projects/${w.a.projectId}/stages/${visit}`,
      payload: { projectId: w.a.projectId, moveTo: w.a.stageId },
      headers: asSession(manager),
    });
    expect(removed.statusCode).toBe(200);
    const parked = await withSystem(w.a.projectId, (tx) =>
      tx.select({ stageId: s.leads.stageId }).from(s.leads).where(eq(s.leads.id, w.a.leadId)),
    );
    expect(parked[0]?.stageId).toBe(w.a.stageId);
    const orphans = await withSystem(w.a.projectId, (tx) =>
      tx.select({ id: s.leads.id }).from(s.leads).where(isNull(s.leads.stageId)),
    );
    expect(orphans).toHaveLength(0);
    const via = await withSystem(w.a.projectId, (tx) =>
      tx
        .select({ data: s.leadEvents.data })
        .from(s.leadEvents)
        .where(eq(s.leadEvents.leadId, w.a.leadId)),
    );
    expect(via.some((event) => (event.data as { via?: string }).via === 'stage_deleted')).toBe(
      true,
    );
    const last = await app.inject({
      method: 'DELETE',
      url: `/projects/${w.a.projectId}/stages/${w.a.stageId}`,
      payload: { projectId: w.a.projectId },
      headers: asSession(manager),
    });
    expect(last.statusCode).toBe(409);
    expect(last.json().error.details.reason).toBe('last_stage');

    const denied = await app.inject({
      method: 'GET',
      url: `/projects/${w.a.projectId}/stages`,
      headers: asSession(client),
    });
    expect(denied.statusCode).toBe(403);
    expect(denied.body).not.toContain('Visit');
    const board = await app.inject({
      method: 'GET',
      url: `/projects/${w.a.projectId}/pipeline`,
      headers: asSession(client),
    });
    expect(board.statusCode).toBe(403);
    const move = await app.inject({
      method: 'POST',
      url: `/projects/${w.a.projectId}/leads/${w.a.leadId}/stage`,
      payload: { projectId: w.a.projectId, stageId: visit },
      headers: asSession(client),
    });
    expect(move.statusCode).toBe(403);
  });

  it('adds two stages at the same time with different positions', async () => {
    const [alpha, beta] = await Promise.all([
      app.inject({
        method: 'POST',
        url: `/projects/${w.b.projectId}/stages`,
        payload: { projectId: w.b.projectId, name: 'Alpha' },
        headers: asSession(manager),
      }),
      app.inject({
        method: 'POST',
        url: `/projects/${w.b.projectId}/stages`,
        payload: { projectId: w.b.projectId, name: 'Beta' },
        headers: asSession(manager),
      }),
    ]);
    expect(alpha.statusCode).toBe(200);
    expect(beta.statusCode).toBe(200);
    expect(alpha.json().position).not.toBe(beta.json().position);
  });
});

describe('a client of A does not see project B', () => {
  const foreign = () => w.b.projectId;

  it('gets 404 on the new route groups', async () => {
    const projectId = foreign();
    const calls: Promise<{ statusCode: number }>[] = [
      app.inject({
        method: 'GET',
        url: `/projects/${projectId}/stages`,
        headers: asSession(client),
      }),
      app.inject({
        method: 'POST',
        url: `/projects/${projectId}/stages`,
        payload: { projectId, name: 'Nope' },
        headers: asSession(client),
      }),
      app.inject({
        method: 'GET',
        url: `/projects/${projectId}/pipeline`,
        headers: asSession(client),
      }),
      app.inject({
        method: 'POST',
        url: `/projects/${projectId}/leads/${w.b.leadId}/stage`,
        payload: { projectId, stageId: w.b.stageId },
        headers: asSession(client),
      }),
      app.inject({
        method: 'GET',
        url: `/projects/${projectId}/integrations`,
        headers: asSession(client),
      }),
      app.inject({
        method: 'POST',
        url: `/projects/${projectId}/integrations/website/connect`,
        payload: { projectId },
        headers: asSession(client),
      }),
      app.inject({
        method: 'PUT',
        url: `/projects/${projectId}/forms/origins`,
        payload: { projectId, origins: ['https://clinic.example'] },
        headers: asSession(client),
      }),
      app.inject({
        method: 'POST',
        url: `/projects/${projectId}/forms/rotate`,
        payload: { projectId },
        headers: asSession(client),
      }),
      app.inject({
        method: 'POST',
        url: `/projects/${projectId}/csv-imports`,
        payload: 'name,phone\nAda,+971501110009\n',
        headers: { ...asSession(client), 'content-type': 'text/csv' },
      }),
      app.inject({
        method: 'GET',
        url: `/notifications?projectId=${projectId}`,
        headers: asSession(client),
      }),
      app.inject({
        method: 'POST',
        url: '/notifications/read',
        payload: { projectId },
        headers: asSession(client),
      }),
    ];
    const results = await Promise.all(calls);
    for (const res of results) expect(res.statusCode).toBe(404);
  });
});
