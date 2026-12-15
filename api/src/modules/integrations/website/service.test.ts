import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { rawClient } from '../../../../tests/helpers/db.ts';
import { getPool } from '../../../db/index.ts';
import { randomToken } from '../../../lib/crypto/index.ts';
import { withSystem } from '../../../lib/tenant/index.ts';
import { leadForms } from '../../leads/schema.ts';
import { pipelineStages } from '../../pipeline/schema.ts';
import { projects } from '../../projects/schema.ts';
import { integrations } from '../hub/schema.ts';
import { acceptFormPost } from './service.ts';

const db = rawClient();
beforeAll(() => db.connect());
afterAll(async () => {
  await db.end();
  await getPool().end();
});

const ORIGIN = 'https://client-site.example';

async function newSite(): Promise<{ projectId: string; key: string }> {
  const projectId = randomUUID();
  const key = randomToken();
  await withSystem(projectId, async (tx) => {
    await tx.insert(projects).values({ id: projectId, name: `Web ${projectId}`, city: 'Dubai' });
    await tx.insert(pipelineStages).values({ projectId, name: 'New', position: 1 });
    const [integration] = await tx
      .insert(integrations)
      .values({ projectId, platform: 'website', status: 'connected', mode: 'live' })
      .returning({ id: integrations.id });
    await tx.insert(leadForms).values({
      projectId,
      integrationId: integration?.id ?? '',
      externalFormId: key,
      name: 'Website',
      mapping: {},
      origins: [ORIGIN],
    });
  });
  return { projectId, key };
}

const post = (key: string, body: unknown, origin: string | null = ORIGIN, ip = '203.0.113.9') =>
  acceptFormPost({
    key,
    origin: origin ?? undefined,
    ip,
    rawBody: typeof body === 'string' ? body : JSON.stringify(body),
    appEnv: 'local',
  });

/** The same columns and join the CRM lead list reads. */
async function crmRows(projectId: string) {
  const r = await db.query(
    `select l.source, l.answers, l.attribution, l.form_id, c.name, c.phone_e164, c.email
       from leads l join contacts c on c.id = l.contact_id
      where l.project_id = $1 order by l.created_at`,
    [projectId],
  );
  return r.rows as Array<Record<string, unknown>>;
}

describe('website form: post to CRM row', () => {
  it('stores any form shape; UTMs and click ids go to attribution', async () => {
    const { projectId, key } = await newSite();
    const res = await post(key, {
      'your-name': 'Omar Haddad',
      tel: '050 412 7781',
      'e-mail': 'omar@example.com',
      message: 'Looking for a villa',
      utm_source: 'google',
      gclid: 'abc123',
    });
    expect(res).toEqual({ ok: true });
    const rows = await crmRows(projectId);
    console.log('CRM ROW (any-shape form):', JSON.stringify(rows, null, 2));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      source: 'website',
      form_id: key,
      attribution: { utm_source: 'google', gclid: 'abc123' },
    });
    // Nothing is lost: every question is on the lead.
    expect(rows[0]?.answers).toMatchObject({ 'your-name': 'Omar Haddad', tel: '050 412 7781' });
  });

  it('standard field names (name, phone, email) become the contact the CRM shows', async () => {
    const { projectId, key } = await newSite();
    await post(key, { name: 'Sara Ali', phone: '0501112233', email: 'sara@example.com' });
    const [row] = await crmRows(projectId);
    console.log('CRM ROW (standard names):', JSON.stringify(row));
    expect(row).toMatchObject({
      name: 'Sara Ali',
      phone_e164: '+971501112233',
      email: 'sara@example.com',
    });
  });

  it('the same person posting twice is one lead with a merge, not two', async () => {
    const { projectId, key } = await newSite();
    await post(key, { name: 'Sara Ali', phone: '0501112233', note: 'first' });
    await post(key, { name: 'Sara Ali', phone: '0501112233', note: 'second' });
    expect(await crmRows(projectId)).toHaveLength(1);
  });

  it.each([
    [
      'wrong origin',
      (k: string) => post(k, { name: 'X', phone: '0501112233' }, 'https://evil.example'),
    ],
    ['no origin', (k: string) => post(k, { name: 'X', phone: '0501112233' }, null)],
    [
      'honeypot filled',
      (k: string) => post(k, { name: 'X', phone: '0501112233', sharkx_hp: 'bot' }),
    ],
    ['body is not JSON', (k: string) => post(k, 'name=X&phone=1')],
    ['array body', (k: string) => post(k, [1, 2])],
    ['non-string value', (k: string) => post(k, { name: 'X', n: 5 })],
  ])('%s: answers ok, stores nothing', async (_label, send) => {
    const { projectId, key } = await newSite();
    expect(await send(key)).toEqual({ ok: true });
    expect(await crmRows(projectId)).toHaveLength(0);
  });

  it('an empty form submit (hidden fields only) is not a lead', async () => {
    const { projectId, key } = await newSite();
    const res = await post(key, {
      tags: 'Korean LP',
      source: 'Korean Laser Hero Form - EN',
      consent: 'on',
      utm_source: 'tiktok',
      utm_medium: 'paid',
    });
    expect(res).toEqual({ ok: true });
    expect(await crmRows(projectId)).toHaveLength(0);
  });

  it('unknown key: answers ok, stores nothing', async () => {
    const { projectId } = await newSite();
    expect(await post(randomToken(), { name: 'X', phone: '0501112233' })).toEqual({ ok: true });
    expect(await crmRows(projectId)).toHaveLength(0);
  });

  it('a burst from one IP is cut off at the rate limit', async () => {
    const { projectId, key } = await newSite();
    const ip = `198.51.100.${Math.floor(Math.random() * 200) + 1}`;
    for (let i = 0; i < 40; i++) {
      await post(
        key,
        { name: `N${i}`, phone: `05011122${String(i).padStart(2, '0')}` },
        ORIGIN,
        ip,
      );
    }
    const rows = await crmRows(projectId);
    console.log('BURST: sent 40, stored', rows.length);
    expect(rows.length).toBeLessThan(40);
  });
});
