import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import { seedUser } from '../../../../tests/helpers/http.ts';
import { getPool } from '../../../db/index.ts';
import { withSystem } from '../../../lib/tenant/index.ts';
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
