import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { and, eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { snapchatPack } from '../../../../tests/fixtures/snapchat/contract.ts';
import { rawClient, seedWorld, type World } from '../../../../tests/helpers/db.ts';
import {
  collectingLog,
  connectFully,
  polledCfg,
  superSession,
} from '../../../../tests/helpers/polled-world.ts';
import { getPool } from '../../../db/index.ts';
import { withSystem } from '../../../lib/tenant/index.ts';
import { makeWebhookProcess } from '../../../worker/jobs/webhook-process.ts';
import { leadForms, leads } from '../../leads/schema.ts';
import { webhookEvents } from '../../webhooks/schema.ts';
import { snapchatAdapter } from './index.ts';
import { receivedAtOf, snapchatProcessEvent } from './process.ts';

// F9b: a stored Snapchat delivery becomes one lead. The body is the lead (there is no list-leads call). A form that
// was disconnected is closed as unrouted and is not replayed when the form is connected again.
const dir = join(import.meta.dirname, '../../../../tests/fixtures/snapchat');
const fixture = (name: string) =>
  JSON.parse(readFileSync(join(dir, `${name}.json`), 'utf8')) as Record<string, unknown>;

const FORM = snapchatPack.forms[0] as string;
const LEAD = 'SC-LEAD-0001';
const raw = rawClient();
let w: World;
const sink = collectingLog();
const log = sink.log;
const project = () => w.a.projectId;

const event = (payload: unknown) => ({ id: randomUUID(), payload, projectId: null });
const leadsOf = (externalId: string) =>
  withSystem(project(), (tx) =>
    tx
      .select()
      .from(leads)
      .where(and(eq(leads.projectId, project()), eq(leads.externalId, externalId))),
  );

beforeAll(async () => {
  await raw.connect();
  w = await seedWorld();
  await raw.query(
    `delete from integrations where platform = 'snapchat' and project_id in ($1, $2)`,
    [w.a.projectId, w.b.projectId],
  );
  await raw.query(`delete from lead_forms where external_form_id like 'snapchat:%'`);
  snapchatPack.stub();
  await connectFully(
    snapchatPack,
    { adapter: snapchatAdapter, session: superSession(w), projectId: project() },
    log,
  );
});
afterEach(() => snapchatPack.resetNetwork());
afterAll(async () => {
  await raw.query('delete from lead_forms where project_id in ($1, $2)', [
    w.a.projectId,
    w.b.projectId,
  ]);
  await raw.end();
  await getPool().end();
});

describe('Snapchat lead delivery', () => {
  it('has a webhook processor and does not poll', () => {
    expect(snapchatAdapter.webhookProvider).toBe('snapchat');
    expect(snapchatAdapter.processEvent).toEqual(expect.any(Function));
    expect(snapchatAdapter.poll).toBeUndefined();
    expect(snapchatAdapter.release).toBe('fixture');
  });

  it('reads a millisecond create_time and an ISO create_time', () => {
    expect(receivedAtOf('1715990163718')).toBe(new Date(1_715_990_163_718).toISOString());
    expect(receivedAtOf('2025-06-23T12:55:39.638Z')).toBe('2025-06-23T12:55:39.638Z');
    const fallback = new Date('2026-01-01T00:00:00.000Z');
    expect(receivedAtOf(undefined, fallback)).toBe(fallback.toISOString());
  });

  it('ingests the documented body: name, phone, email, form, campaign and ad', async () => {
    const body = fixture('webhook-lead');
    expect(await snapchatProcessEvent(event(body), polledCfg, log)).toEqual({ note: null });
    const [lead] = await leadsOf(LEAD);
    expect(lead).toMatchObject({
      source: 'snapchat',
      formId: `snapchat:${FORM}`,
      campaign: 'Villas December',
      isTest: false,
      attribution: { adId: 'ab000000-0000-4000-8000-000000000001' },
    });
    expect(lead?.createdAt && new Date(lead.createdAt).toISOString()).toBe(
      new Date(1_715_990_163_718).toISOString(),
    );
    const contact = await raw.query('select name, phone_e164, email from contacts where id = $1', [
      lead?.contactId,
    ]);
    expect(contact.rows[0]).toEqual({
      name: 'Omar Haddad',
      phone_e164: '+971502223344',
      email: 'omar@example.test',
    });
  });

  it('the same lead id again is one row', async () => {
    const body = fixture('webhook-lead');
    await snapchatProcessEvent(event(body), polledCfg, log);
    await snapchatProcessEvent(event(body), polledCfg, log);
    expect(await leadsOf(LEAD)).toHaveLength(1);
  });

  it('a delivery flagged is_test is stored as a test lead', async () => {
    const body = fixture('webhook-test-lead');
    expect(await snapchatProcessEvent(event(body), polledCfg, log)).toEqual({ note: null });
    expect((await leadsOf('SC-LEAD-TEST'))[0]?.isTest).toBe(true);
  });

  it('a missing is_test is a real lead, and a non-boolean is_test is not a bad envelope', async () => {
    const base = fixture('webhook-lead');
    const absent = {
      ...base,
      lead_id: 'SC-LEAD-REAL',
      email: 'real.flag@example.test',
      phone_number: '+971509990001',
    };
    expect(await snapchatProcessEvent(event(absent), polledCfg, log)).toEqual({ note: null });
    expect((await leadsOf('SC-LEAD-REAL'))[0]?.isTest).toBe(false);

    const word = {
      ...base,
      lead_id: 'SC-LEAD-WORD',
      email: 'word.flag@example.test',
      phone_number: '+971509990002',
      is_test: 'true',
    };
    expect(await snapchatProcessEvent(event(word), polledCfg, log)).toEqual({ note: null });
    expect((await leadsOf('SC-LEAD-WORD'))[0]?.isTest).toBe(false);
  });

  it('a broken connection still ingests, so an outage does not drop the lead', async () => {
    await raw.query(
      `update integrations set status = 'broken' where project_id = $1 and platform = 'snapchat'`,
      [project()],
    );
    try {
      const body = {
        ...fixture('webhook-lead'),
        lead_id: 'SC-LEAD-BROKEN',
        email: 'broken.status@example.test',
        phone_number: '+971509990003',
      };
      expect(await snapchatProcessEvent(event(body), polledCfg, log)).toEqual({ note: null });
      expect(await leadsOf('SC-LEAD-BROKEN')).toHaveLength(1);
    } finally {
      await raw.query(
        `update integrations set status = 'connected' where project_id = $1 and platform = 'snapchat'`,
        [project()],
      );
    }
  });

  it('a form nobody connected is unrouted and stores no lead', async () => {
    const before = (
      await raw.query(`select 1 from leads where project_id = $1 and source = 'snapchat'`, [
        project(),
      ])
    ).rowCount;
    const out = await snapchatProcessEvent(
      event({ ...fixture('webhook-lead'), form_id: 'a-form-nobody-connected', lead_id: 'SC-NONE' }),
      polledCfg,
      log,
    );
    expect(out).toEqual({ note: 'unrouted' });
    expect(
      (
        await raw.query(`select 1 from leads where project_id = $1 and source = 'snapchat'`, [
          project(),
        ])
      ).rowCount,
    ).toBe(before);
  });

  it('a body that is not a lead is a bad envelope', async () => {
    expect(await snapchatProcessEvent(event({ form_id: FORM }), polledCfg, log)).toEqual({
      note: 'bad_envelope',
    });
    expect(await snapchatProcessEvent(event([1, 2]), polledCfg, log)).toEqual({
      note: 'bad_envelope',
    });
  });

  it('a disconnected form is closed as unrouted and is not replayed after the form comes back', async () => {
    const external = `snapchat:${FORM}`;
    const saved = await withSystem(project(), async (tx) => {
      const [row] = await tx.select().from(leadForms).where(eq(leadForms.externalFormId, external));
      return row;
    });
    if (!saved) throw new Error('form was not saved');
    await withSystem(project(), (tx) => tx.delete(leadForms).where(eq(leadForms.id, saved.id)));

    const payload = {
      ...fixture('webhook-lead'),
      lead_id: 'SC-LEAD-DISC',
      email: 'disconnected@example.test',
    };
    const stored = await withSystem(null, async (tx) => {
      const [row] = await tx
        .insert(webhookEvents)
        .values({ provider: 'snapchat', externalId: `sha256:${randomUUID()}`, payload })
        .returning();
      return row;
    });
    if (!stored) throw new Error('event was not stored');
    const run = makeWebhookProcess(
      new Map([
        [
          'snapchat',
          (e: Parameters<typeof snapchatProcessEvent>[0]) =>
            snapchatProcessEvent(e, polledCfg, log),
        ],
      ]),
    );
    await run({ webhookEventId: stored.id }, { id: 'j', retryCount: 0 });
    const closed = await withSystem(null, async (tx) => {
      const [row] = await tx.select().from(webhookEvents).where(eq(webhookEvents.id, stored.id));
      return row;
    });
    expect(closed?.error).toBe('unrouted');
    expect(closed?.processedAt).not.toBeNull();
    expect(await leadsOf('SC-LEAD-DISC')).toHaveLength(0);

    await withSystem(project(), (tx) =>
      tx.insert(leadForms).values({
        id: saved.id,
        projectId: saved.projectId,
        integrationId: saved.integrationId,
        externalFormId: saved.externalFormId,
        name: saved.name,
        mapping: saved.mapping,
      }),
    );
    await run({ webhookEventId: stored.id }, { id: 'j', retryCount: 0 });
    expect(await leadsOf('SC-LEAD-DISC')).toHaveLength(0);

    // A new person, so this is a new lead and not a merge into the one already stored for this form.
    const again = {
      ...payload,
      lead_id: 'SC-LEAD-AFTER',
      first_name: 'Hana',
      last_name: 'Faris',
      email: 'hana.faris@example.test',
      phone_number: '+971503334455',
    };
    expect(await snapchatProcessEvent(event(again), polledCfg, log)).toEqual({ note: null });
    expect(await leadsOf('SC-LEAD-AFTER')).toHaveLength(1);
  });

  it('the log never carries the lead or the signing secret', () => {
    const text = sink.lines.join('\n');
    expect(text).not.toContain('omar@example.test');
    expect(text).not.toContain('+971502223344');
    expect(text).not.toContain('SC-HMAC-FIXTURE');
    expect(text).not.toContain('Omar Haddad');
  });
});
