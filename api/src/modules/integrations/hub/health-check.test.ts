import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import { seedUser } from '../../../../tests/helpers/http.ts';
import { getPool } from '../../../db/index.ts';
import { withSystem } from '../../../lib/tenant/index.ts';
import { notifications } from '../../notifications/schema.ts';
import { projects } from '../../projects/schema.ts';
import { webhookEvents } from '../../webhooks/schema.ts';
import { healthNote } from '../../whatsapp/health.ts';
import type { LeadAdapter } from '../_shared/adapter.ts';
import type { ConnectConfig } from '../connect/config.ts';
import { checkIntegrationHealth } from './health-check.ts';
import { integrations, integrationTokens } from './schema.ts';

afterAll(() => getPool().end());

const cfg = {
  meta: null,
  google: null,
  tiktok: null,
  linkedin: null,
  snapchat: null,
  ring: null,
  stateSecret: 'health-check-test',
  apiUrl: 'http://localhost:4000',
  appUrl: 'http://localhost:3000',
} as ConnectConfig;

const DAY = 86_400_000;

type Sent = { to: string; data: unknown };

function capture() {
  const sent: Sent[] = [];
  const enqueue = (async (_name: string, data: { to: string; data: unknown }) => {
    sent.push({ to: data.to, data: data.data });
    return 'job';
  }) as unknown as Parameters<typeof checkIntegrationHealth>[0]['enqueue'];
  return { sent, enqueue };
}

async function clientWithMeta(o: { expiresAt: Date; lastDataAt: Date; platform?: string }) {
  const projectId = randomUUID();
  await withSystem(projectId, async (tx) => {
    await tx.insert(projects).values({ id: projectId, name: `Health ${projectId.slice(0, 8)}` });
  });
  const manager = await seedUser({ role: 'manager' });
  const client = await seedUser({ role: 'client', projectId });
  const integrationId = await withSystem(projectId, async (tx) => {
    const [row] = await tx
      .insert(integrations)
      .values({
        projectId,
        platform: o.platform ?? 'meta',
        status: 'connected',
        mode: 'fixture',
        lastDataAt: o.lastDataAt,
      })
      .returning({ id: integrations.id });
    if (!row) throw new Error('integration insert returned nothing');
    await tx.insert(integrationTokens).values({
      projectId,
      integrationId: row.id,
      accountRef: 'oauth',
      encValue: 'enc',
      keyId: 'k1',
      expiresAt: o.expiresAt,
    });
    return row.id;
  });
  return { projectId, integrationId, client, manager };
}

const statusOf = (projectId: string, integrationId: string) =>
  withSystem(projectId, async (tx) => {
    const [row] = await tx
      .select({ status: integrations.status, note: integrations.note })
      .from(integrations)
      .where(eq(integrations.id, integrationId));
    return row;
  });

describe('integration health', () => {
  const now = new Date('2026-06-01T12:00:00.000Z');

  it('an expired token is broken, one alert, and a second check stays quiet', async () => {
    const { projectId, integrationId, client } = await clientWithMeta({
      expiresAt: new Date(now.getTime() - DAY),
      lastDataAt: now,
    });
    const { sent, enqueue } = capture();
    const first = await checkIntegrationHealth({
      now,
      cfg,
      enqueue,
      refresh: false,
      alertTo: 'alerts@sharkx.test',
      only: { projectId },
    });
    expect(first.changed).toBe(1);
    expect(first.alerted).toBe(1);
    expect(await statusOf(projectId, integrationId)).toEqual({
      status: 'broken',
      note: 'token_expired',
    });
    expect(sent.map((s) => s.to).sort()).toEqual([client.email, 'alerts@sharkx.test'].sort());
    for (const s of sent) {
      expect(JSON.stringify(s.data)).not.toMatch(/@|\+971/);
      expect(JSON.stringify(s.data)).toContain('token_expired');
    }
    sent.length = 0;
    const second = await checkIntegrationHealth({
      now,
      cfg,
      enqueue,
      refresh: false,
      alertTo: 'alerts@sharkx.test',
      only: { projectId },
    });
    expect(second.changed).toBe(0);
    expect(sent).toEqual([]);
  });

  it('fourteen days without a lead asks for attention', async () => {
    const { projectId, integrationId } = await clientWithMeta({
      expiresAt: new Date(now.getTime() + 30 * DAY),
      lastDataAt: new Date(now.getTime() - 20 * DAY),
    });
    const { enqueue } = capture();
    await checkIntegrationHealth({
      now,
      cfg,
      enqueue,
      refresh: false,
      alertTo: null,
      only: { projectId },
    });
    expect(await statusOf(projectId, integrationId)).toEqual({
      status: 'needs_attention',
      note: 'no_leads_14_days',
    });
  });

  it('a recent webhook failure asks for attention', async () => {
    const { projectId, integrationId } = await clientWithMeta({
      expiresAt: new Date(now.getTime() + 30 * DAY),
      lastDataAt: now,
    });
    await withSystem(null, (tx) =>
      tx.insert(webhookEvents).values({
        provider: 'meta',
        externalId: randomUUID(),
        projectId,
        payload: { ok: true },
        error: 'signature_rejected',
      }),
    );
    const { enqueue } = capture();
    await checkIntegrationHealth({
      now,
      cfg,
      enqueue,
      refresh: false,
      alertTo: null,
      only: { projectId },
    });
    expect(await statusOf(projectId, integrationId)).toEqual({
      status: 'needs_attention',
      note: 'webhook_errors',
    });
  });

  it('a flapping connection alerts three times in an hour, then stops', async () => {
    const row = await clientWithMeta({
      expiresAt: new Date(now.getTime() - DAY),
      lastDataAt: now,
    });
    const { sent, enqueue } = capture();
    const run = () =>
      checkIntegrationHealth({
        now,
        cfg,
        enqueue,
        refresh: false,
        alertTo: 'alerts@sharkx.test',
        only: { projectId: row.projectId },
      });
    const setExpiry = (expired: boolean) =>
      withSystem(row.projectId, (tx) =>
        tx
          .update(integrationTokens)
          .set({ expiresAt: new Date(now.getTime() + (expired ? -1 : 30) * DAY) })
          .where(eq(integrationTokens.integrationId, row.integrationId)),
      );
    let down = 0;
    let up = 0;
    for (let i = 0; i < 4; i++) {
      await setExpiry(true);
      down += (await run()).alerted;
      await setExpiry(false);
      await withSystem(row.projectId, (tx) =>
        tx
          .update(integrations)
          .set({ lastDataAt: now })
          .where(eq(integrations.id, row.integrationId)),
      );
      up += (await run()).alerted;
    }
    expect(down).toBe(3);
    expect(up).toBe(0);
    expect(sent.filter((s) => s.to === 'alerts@sharkx.test')).toHaveLength(3);
  });

  it('does not alert again when WhatsApp already wrote the same state', async () => {
    const row = await clientWithMeta({
      expiresAt: new Date(now.getTime() + 30 * DAY),
      lastDataAt: now,
      platform: 'whatsapp',
    });
    const note = 'already-set';
    let refreshes = 0;
    const adapter = {
      platform: 'whatsapp',
      release: 'fixture',
      steps: [],
      connectEnabled: () => false,
      reasonKey: null,
      health: async (ref: { integrationId: string }) => {
        if (ref.integrationId !== row.integrationId) {
          return { status: 'connected' as const, note: null };
        }
        return { status: 'needs_attention' as const, note };
      },
      refresh: async (ref: { projectId: string; integrationId: string }) => {
        if (ref.integrationId !== row.integrationId) {
          return { status: 'connected' as const, note: null };
        }
        refreshes += 1;
        await withSystem(ref.projectId, (tx) =>
          tx
            .update(integrations)
            .set({ status: 'needs_attention', note })
            .where(eq(integrations.id, ref.integrationId)),
        );
        return { status: 'needs_attention' as const, note };
      },
    } as LeadAdapter;
    const { sent, enqueue } = capture();
    const out = await checkIntegrationHealth({
      now,
      cfg,
      enqueue,
      refresh: true,
      alertTo: 'alerts@sharkx.test',
      only: { projectId: row.projectId },
      adapters: [adapter],
    });
    expect(refreshes).toBe(1);
    expect(out.alerted).toBe(0);
    expect(sent).toEqual([]);
    expect(await statusOf(row.projectId, row.integrationId)).toEqual({
      status: 'needs_attention',
      note,
    });
  });

  it('alerts when the WhatsApp read is worse than the probe because the token expired', async () => {
    const row = await clientWithMeta({
      expiresAt: new Date(now.getTime() - DAY),
      lastDataAt: now,
      platform: 'whatsapp',
    });
    const adapter = {
      platform: 'whatsapp',
      release: 'fixture',
      steps: [],
      connectEnabled: () => false,
      reasonKey: null,
      health: async () => ({ status: 'broken' as const, note: healthNote('token_expired') }),
      refresh: async () => ({ status: 'connected' as const, note: null }),
    } as LeadAdapter;
    const { sent, enqueue } = capture();
    const out = await checkIntegrationHealth({
      now,
      cfg,
      enqueue,
      refresh: true,
      alertTo: 'alerts@sharkx.test',
      only: { projectId: row.projectId },
      adapters: [adapter],
    });
    expect(out.alerted).toBe(1);
    expect(sent.some((s) => JSON.stringify(s.data).includes('token_expired'))).toBe(true);
    expect(await statusOf(row.projectId, row.integrationId)).toMatchObject({ status: 'broken' });
  });

  it('a good probe clears a stored access failure and does not email the recovery', async () => {
    const row = await clientWithMeta({
      expiresAt: new Date(now.getTime() + 30 * DAY),
      lastDataAt: now,
      platform: 'google',
    });
    await withSystem(row.projectId, (tx) =>
      tx
        .update(integrations)
        .set({ status: 'broken', note: 'google_access' })
        .where(eq(integrations.id, row.integrationId)),
    );
    const adapter = {
      platform: 'google',
      release: 'fixture',
      steps: [],
      connectEnabled: () => false,
      reasonKey: null,
      health: async () => ({ status: 'broken' as const, note: 'google_access' }),
      refresh: async () => ({ status: 'connected' as const, note: null }),
    } as LeadAdapter;
    const { sent, enqueue } = capture();
    const out = await checkIntegrationHealth({
      now,
      cfg,
      enqueue,
      refresh: true,
      alertTo: 'alerts@sharkx.test',
      only: { projectId: row.projectId },
      adapters: [adapter],
    });
    expect(out.alerted).toBe(0);
    expect(sent).toEqual([]);
    expect(await statusOf(row.projectId, row.integrationId)).toEqual({
      status: 'connected',
      note: null,
    });
  });
});

// R20 S3: "no leads in 14 days" stays on the card and in the bell, and emails nobody. A real reason still does.
describe('a quiet connection (R20 S3)', () => {
  const now = new Date('2026-06-01T12:00:00.000Z');
  const INBOX = 'alerts@sharkx.test';
  const daysAgo = (n: number) => new Date(now.getTime() - n * DAY);

  type Conn = Awaited<ReturnType<typeof clientWithMeta>>;

  /** A Meta connection whose last lead is 20 days old and whose token is fine. */
  const quietConnection = (expiresInDays = 30) =>
    clientWithMeta({
      expiresAt: new Date(now.getTime() + expiresInDays * DAY),
      lastDataAt: daysAgo(20),
    });

  async function check(c: Conn, at: Date = now) {
    const { sent, enqueue } = capture();
    await checkIntegrationHealth({
      now: at,
      cfg,
      enqueue,
      refresh: false,
      alertTo: INBOX,
      only: { projectId: c.projectId },
    });
    return sent;
  }

  /** How many connection bells this client user and this manager have for the connection. */
  async function bells(c: Conn) {
    const rows = await withSystem(c.projectId, (tx) =>
      tx
        .select({ userId: notifications.userId, kind: notifications.kind })
        .from(notifications)
        .where(eq(notifications.refId, c.integrationId)),
    );
    const of = (userId: string) =>
      rows.filter((r) => r.userId === userId && r.kind === 'connection_issue').length;
    return { client: of(c.client.id), manager: of(c.manager.id) };
  }

  const setExpiry = (c: Conn, days: number) =>
    withSystem(c.projectId, (tx) =>
      tx
        .update(integrationTokens)
        .set({ expiresAt: new Date(now.getTime() + days * DAY) })
        .where(eq(integrationTokens.integrationId, c.integrationId)),
    );

  const webhookFailure = (c: Conn) =>
    withSystem(null, (tx) =>
      tx.insert(webhookEvents).values({
        provider: 'meta',
        externalId: randomUUID(),
        projectId: c.projectId,
        payload: { ok: true },
        error: 'signature_rejected',
        receivedAt: daysAgo(0),
      }),
    );

  /** One alert bundle: the alert inbox and the client user, once each, with this reason. */
  function expectOneEmail(c: Conn, sent: Sent[], reason: string) {
    expect(sent.map((s) => s.to).sort()).toEqual([c.client.email, INBOX].sort());
    for (const s of sent) expect(s.data).toMatchObject({ reason });
  }

  it('reaching 14 days shows needs attention and rings the bell, with no email', async () => {
    const c = await clientWithMeta({
      expiresAt: new Date(now.getTime() + 60 * DAY),
      lastDataAt: daysAgo(13),
    });
    expect(await check(c)).toEqual([]);
    expect(await statusOf(c.projectId, c.integrationId)).toMatchObject({ status: 'connected' });
    const later = new Date(now.getTime() + 2 * DAY);
    expect(await check(c, later)).toEqual([]);
    expect(await statusOf(c.projectId, c.integrationId)).toEqual({
      status: 'needs_attention',
      note: 'no_leads_14_days',
    });
    expect(await bells(c)).toEqual({ client: 1, manager: 1 });
    expect(await check(c, later)).toEqual([]);
    expect(await bells(c)).toEqual({ client: 1, manager: 1 });
  });

  it('a new connection that never had a lead: the same', async () => {
    const c = await quietConnection();
    await withSystem(c.projectId, (tx) =>
      tx
        .update(integrations)
        .set({ lastDataAt: null, createdAt: daysAgo(15) })
        .where(eq(integrations.id, c.integrationId)),
    );
    expect(await check(c)).toEqual([]);
    expect(await statusOf(c.projectId, c.integrationId)).toEqual({
      status: 'needs_attention',
      note: 'no_leads_14_days',
    });
    expect(await bells(c)).toEqual({ client: 1, manager: 1 });
    expect(await check(c)).toEqual([]);
  });

  it('a quiet connection whose token is about to expire sends one email with the expiry', async () => {
    const c = await quietConnection();
    expect(await check(c)).toEqual([]);
    await setExpiry(c, 5);
    expectOneEmail(c, await check(c), 'expires_in_5_days');
    expect(await bells(c)).toEqual({ client: 2, manager: 2 });
    expect(await check(c)).toEqual([]);
    // The next day's count, and going back to merely quiet, send nothing.
    expect(await check(c, new Date(now.getTime() + DAY))).toEqual([]);
    await setExpiry(c, 30);
    expect(await check(c)).toEqual([]);
    expect(await statusOf(c.projectId, c.integrationId)).toMatchObject({
      note: 'no_leads_14_days',
    });
    expect(await bells(c)).toEqual({ client: 2, manager: 2 });
  });

  it('a quiet connection with webhook errors shows webhook_errors and sends one email', async () => {
    // Both at the first check: "no leads" must not hide the real reason.
    const fresh = await quietConnection();
    await webhookFailure(fresh);
    expectOneEmail(fresh, await check(fresh), 'webhook_errors');
    expect(await statusOf(fresh.projectId, fresh.integrationId)).toEqual({
      status: 'needs_attention',
      note: 'webhook_errors',
    });
    expect(await check(fresh)).toEqual([]);

    // Already quiet when the errors start: the state does not change, the reason does.
    const c = await quietConnection();
    expect(await check(c)).toEqual([]);
    await webhookFailure(c);
    expectOneEmail(c, await check(c), 'webhook_errors');
    expect(await bells(c)).toEqual({ client: 2, manager: 2 });
    expect(await check(c)).toEqual([]);
  });

  it('a quiet connection that breaks sends one email', async () => {
    const c = await quietConnection();
    expect(await check(c)).toEqual([]);
    await setExpiry(c, -1);
    expectOneEmail(c, await check(c), 'token_expired');
    expect(await statusOf(c.projectId, c.integrationId)).toMatchObject({ status: 'broken' });
    expect(await check(c)).toEqual([]);
  });

  it('WhatsApp still emails about the app not opened for 14 days', async () => {
    const c = await clientWithMeta({
      expiresAt: new Date(now.getTime() + 30 * DAY),
      lastDataAt: daysAgo(20),
      platform: 'whatsapp',
    });
    const adapter = {
      platform: 'whatsapp',
      release: 'fixture',
      steps: [],
      connectEnabled: () => false,
      reasonKey: null,
      health: async () => ({ status: 'needs_attention' as const, note: healthNote('inactivity') }),
    } as LeadAdapter;
    const { sent, enqueue } = capture();
    const run = () =>
      checkIntegrationHealth({
        now,
        cfg,
        enqueue,
        refresh: false,
        alertTo: INBOX,
        only: { projectId: c.projectId },
        adapters: [adapter],
      });
    await run();
    expectOneEmail(c, sent, 'connection_changed');
    sent.length = 0;
    await run();
    expect(sent).toEqual([]);
  });
});
