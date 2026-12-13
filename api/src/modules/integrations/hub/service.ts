import { and, eq } from 'drizzle-orm';
import type {
  ConnectionRow,
  ConnectionsResponse,
  HubCard,
  HubPlatform,
  HubResponse,
  ListChoicesResponse,
  StartConnectResponse,
} from '../../../contracts/hub.ts';
import { can } from '../../../contracts/session.ts';
import { AppError } from '../../../lib/errors/index.ts';
import type { ResolvedSession } from '../../../lib/http/route.ts';
import { withTenant } from '../../../lib/tenant/index.ts';
import { audit } from '../../audit/index.ts';
import { actorOf } from '../../auth/actor.ts';
import { assertCan } from '../../leads/index.ts';
import { projects } from '../../projects/schema.ts';
import { disconnectWhatsAppNumber } from '../../whatsapp/service.ts';
import type { AdapterLog, Configured, LeadAdapter } from '../_shared/adapter.ts';
import type { ConnectConfig } from '../connect/config.ts';
import { startCsv } from '../csv/service.ts';
import { startWebsite } from '../website/service.ts';
import { adapterByPlatform, adapters, healthRank, platformRank } from './registry.ts';
import { integrations } from './schema.ts';

type IntegrationRow = typeof integrations.$inferSelect;

function cardOf(
  adapter: LeadAdapter,
  row: IntegrationRow | undefined,
  configured: Configured,
): HubCard {
  const enabled = adapter.connectEnabled(configured);
  return {
    platform: adapter.platform,
    release: !enabled && adapter.awaitingUntilConfigured ? 'awaiting' : adapter.release,
    status: row?.status ?? 'not_connected',
    accountLabel: row?.accountLabel ?? null,
    lastDataAt: row?.lastDataAt ? row.lastDataAt.toISOString() : null,
    note: row?.note ?? null,
    connectEnabled: enabled,
    reasonKey: enabled ? null : adapter.reasonKey,
  };
}

function byHealth<T extends { status: HubCard['status']; platform: HubPlatform }>(
  a: T,
  b: T,
): number {
  return (
    healthRank(a.status) - healthRank(b.status) ||
    platformRank(a.platform) - platformRank(b.platform)
  );
}

export async function listHub(
  session: ResolvedSession,
  projectId: string,
  configured: Configured,
): Promise<HubResponse> {
  assertCan(session, 'integration.manage', projectId);
  return withTenant(session, async (tx) => {
    const rows = await tx.select().from(integrations).where(eq(integrations.projectId, projectId));
    const byPlatform = new Map(rows.map((r) => [r.platform, r]));
    const cards = adapters.map((adapter) =>
      cardOf(adapter, byPlatform.get(adapter.platform), configured),
    );
    cards.sort(byHealth);
    return { cards };
  });
}

export async function listConnections(
  session: ResolvedSession,
  attention: 'needs' | 'all',
  configured: Configured,
): Promise<ConnectionsResponse> {
  if (!can(session, 'agency.read')) throw new AppError('FORBIDDEN');
  return withTenant(session, async (tx) => {
    const clients = await tx.select({ id: projects.id, name: projects.name }).from(projects);
    const rows = await tx.select().from(integrations);
    const byKey = new Map(rows.map((r) => [`${r.projectId}:${r.platform}`, r]));
    const out: ConnectionRow[] = [];
    for (const client of clients) {
      for (const adapter of adapters) {
        const card = cardOf(adapter, byKey.get(`${client.id}:${adapter.platform}`), configured);
        if (
          attention === 'needs' &&
          card.status !== 'broken' &&
          card.status !== 'needs_attention'
        ) {
          continue;
        }
        out.push({ ...card, projectId: client.id, projectName: client.name });
      }
    }
    out.sort((a, b) => byHealth(a, b) || a.projectName.localeCompare(b.projectName));
    return { rows: out };
  });
}

export async function startConnect(
  session: ResolvedSession,
  projectId: string,
  platform: HubPlatform,
  configured: Configured,
  cfg: ConnectConfig,
): Promise<StartConnectResponse> {
  assertCan(session, 'integration.manage', projectId);
  const adapter = adapterByPlatform.get(platform);
  if (!adapter) throw new AppError('VALIDATION', { details: { reason: 'platform' } });
  if (!adapter.connectEnabled(configured)) {
    throw new AppError('VALIDATION', { details: { reason: adapter.reasonKey ?? 'awaiting' } });
  }

  if (platform === 'website') {
    const started = await startWebsite(session, projectId);
    return {
      platform,
      integrationId: started.integrationId,
      steps: adapter.steps,
      release: adapter.release,
      connectEnabled: true,
      reasonKey: null,
      snippet: {
        formId: started.snippet.formId,
        key: started.snippet.key,
        origins: started.snippet.origins,
      },
    };
  }
  if (platform === 'csv') {
    const started = await startCsv(session, projectId);
    return {
      platform,
      integrationId: started.integrationId,
      steps: adapter.steps,
      release: adapter.release,
      connectEnabled: true,
      reasonKey: null,
    };
  }

  if (adapter.oauth) {
    const started = await adapter.oauth.start(session, projectId, cfg);
    await withTenant(session, (tx) =>
      audit(tx, {
        actor: actorOf(session),
        action: 'integration.connect_started',
        projectId,
        entity: 'integration',
        entityId: started.integrationId,
        meta: { platform },
      }),
    );
    return {
      platform,
      integrationId: started.integrationId,
      steps: adapter.steps,
      release: adapter.release,
      connectEnabled: true,
      reasonKey: null,
      oauthUrl: started.oauthUrl,
    };
  }

  // WhatsApp. The QR step's existing route writes the row and the token; this call does not.
  return withTenant(session, async (tx) => {
    const [hit] = await tx
      .select({ id: integrations.id })
      .from(integrations)
      .where(and(eq(integrations.projectId, projectId), eq(integrations.platform, 'whatsapp')));
    await audit(tx, {
      actor: actorOf(session),
      action: 'integration.connect_started',
      projectId,
      entity: 'integration',
      ...(hit ? { entityId: hit.id } : {}),
      meta: { platform: 'whatsapp', reconnect: !!hit },
    });
    return {
      platform,
      integrationId: hit?.id ?? null,
      steps: adapter.steps,
      release: adapter.release,
      connectEnabled: true,
      reasonKey: null,
    };
  });
}

/** Meta: Pages, then the chosen Page's lead forms. Google has no pick-list without the Ads API (plan D-G1). */
export async function listChoices(
  projectId: string,
  platform: HubPlatform,
  cfg: ConnectConfig,
): Promise<ListChoicesResponse> {
  const choices = adapterByPlatform.get(platform)?.choices;
  return choices ? choices(projectId, cfg) : { choices: [] };
}

/** One audit row (`integration.choices_saved`) written by the adapter, before anything is saved elsewhere. */
export async function saveChoices(
  session: ResolvedSession,
  projectId: string,
  platform: HubPlatform,
  ids: string[],
  cfg: ConnectConfig,
): Promise<void> {
  const save = adapterByPlatform.get(platform)?.saveChoices;
  if (!save) throw new AppError('VALIDATION', { details: { reason: 'no_select_step' } });
  return save(session, projectId, ids, cfg);
}

/**
 * L6: take a connection apart. The adapter does the work in one transaction and writes the one audit row; a platform
 * without a `disconnect` slot answers a validation error (the web app never offers the button for those).
 */
export async function disconnect(
  session: ResolvedSession,
  projectId: string,
  platform: HubPlatform,
  cfg: ConnectConfig,
  log: AdapterLog,
  numberId?: string,
): Promise<{ ok: true; pages: number; forms: number; numbers?: number }> {
  assertCan(session, 'integration.manage', projectId);
  if (numberId && platform !== 'whatsapp') {
    throw new AppError('VALIDATION', { details: { reason: 'number_id' } });
  }
  if (platform === 'whatsapp') {
    if (!numberId) throw new AppError('VALIDATION', { details: { reason: 'number_id' } });
    const counts = await disconnectWhatsAppNumber(session, projectId, numberId, cfg, log);
    return { ok: true, ...counts };
  }
  const run = adapterByPlatform.get(platform)?.disconnect;
  if (!run) throw new AppError('VALIDATION', { details: { reason: 'no_disconnect' } });
  const counts = await run(session, projectId, cfg, log);
  return { ok: true, ...counts };
}
