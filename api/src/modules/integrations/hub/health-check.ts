import { and, eq, sql } from 'drizzle-orm';
import type { HealthState, Source } from '../../../contracts/common.ts';
import { source } from '../../../contracts/common.ts';
import { getEmailEnv } from '../../../lib/env.ts';
import { reportError } from '../../../lib/errors/index.ts';
import { enqueue as defaultEnqueue } from '../../../lib/queue/index.ts';
import { hit, rateKey } from '../../../lib/rate-limit/index.ts';
import { emitChange, withSystem } from '../../../lib/tenant/index.ts';
import { projectMembers } from '../../../lib/tenant/schema.ts';
import { audit } from '../../audit/index.ts';
import { users } from '../../auth/schema.ts';
import { notifyTx } from '../../notifications/index.ts';
import { projects } from '../../projects/schema.ts';
import { healthNote } from '../../whatsapp/health.ts';
import type { LeadAdapter } from '../_shared/adapter.ts';
import { quietHealth, worstOf } from '../_shared/health.ts';
import type { ConnectConfig } from '../connect/config.ts';
import { adapters as registryAdapters } from './registry.ts';
import { integrations } from './schema.ts';

// F14a: every 5 minutes, each adapter's health() becomes integrations.status and note.
// A change is one feed row. A move to needs attention or broken also rings the bell and sends one
// email bundle (alert inbox + that client's users, no personal data). refresh() is the platform
// probe, about once an hour. WhatsApp's refresh already writes and alerts; this job alerts only
// when the value it is about to write is not the value already stored after that probe.

const DAY = 86_400_000;
const ALERT = { limit: 3, windowSec: 3600 } as const;
const REFRESH_WINDOW = { limit: 1, windowSec: 3600 } as const;
const CODE = /^[a-z0-9_]{1,80}$/;

// Notes health() repeats until refresh() has seen the platform accept the token.
const ACCESS_NOTES = new Set([
  'google_access',
  'tiktok_access',
  'linkedin_access',
  'snapchat_access',
]);

const RANK: Record<HealthState, number> = {
  broken: 0,
  needs_attention: 1,
  not_connected: 2,
  connected: 3,
};

type Result = { status: HealthState; note: string | null };

export type HealthCheckDeps = {
  now?: Date;
  cfg: ConnectConfig;
  enqueue?: typeof defaultEnqueue;
  /** true forces the hourly probe, false skips it, omitted uses the one-per-hour gate. */
  refresh?: boolean;
  adapters?: readonly LeadAdapter[];
  /** Alert inbox. Omitted reads ALERT_EMAIL. Null sends no inbox copy. */
  alertTo?: string | null;
  /** Tests pass one client so a run cannot rewrite every other connection in the database. */
  only?: { projectId: string };
};

const norm = (h: { status: HealthState; note?: string | null }): Result => ({
  status: h.status,
  note: h.note ?? null,
});

/** A reason code safe to put in an email: never a sentence that could carry a name. */
export function reasonCode(note: string | null): string {
  if (note && CODE.test(note)) return note;
  if (note === healthNote('token_expired')) return 'token_expired';
  if (note === healthNote('token_expiring')) return 'token_expiring';
  return 'connection_changed';
}

async function refreshDue(integrationId: string, refresh: boolean | undefined): Promise<boolean> {
  if (refresh === false) return false;
  if (refresh === true) return true;
  return withSystem(
    null,
    async (tx) =>
      (await hit(tx, rateKey('integration-refresh', integrationId), REFRESH_WINDOW)).allowed,
  );
}

async function webhookTrouble(projectId: string, provider: string, now: Date): Promise<boolean> {
  const since = new Date(now.getTime() - DAY);
  const res = await withSystem(null, (tx) =>
    tx.execute<{ n: string }>(sql`
      select count(*)::text as n from webhook_events
      where project_id = ${projectId}::uuid
        and provider = ${provider}
        and received_at > ${since}
        and (
          (error is not null and error ~ '(token|signature|permission|access|webhook)')
          or (processed_at is null and sweep_count >= 3)
        )
    `),
  );
  return Number(res.rows[0]?.n ?? 0) > 0;
}

async function alertConnection(
  projectId: string,
  integrationId: string,
  platform: string,
  result: Result,
  enqueue: typeof defaultEnqueue,
  alertTo: string | null,
): Promise<boolean> {
  const allowed = await withSystem(
    null,
    async (tx) => (await hit(tx, rateKey('health-alert', integrationId), ALERT)).allowed,
  );
  if (!allowed) return false;

  const clientUsers = await withSystem(projectId, async (tx) => {
    for (const role of ['manager', 'super_admin', 'client'] as const) {
      await notifyTx(tx, {
        projectId,
        role,
        kind: 'connection_issue',
        refId: integrationId,
        email: true,
      });
    }
    return tx
      .select({ email: users.email, locale: users.locale })
      .from(projectMembers)
      .innerJoin(users, eq(users.id, projectMembers.userId))
      .where(
        and(
          eq(projectMembers.projectId, projectId),
          eq(users.role, 'client'),
          eq(users.status, 'active'),
        ),
      );
  });

  const data = {
    state: result.status as 'needs_attention' | 'broken',
    platform: /^[a-z]+$/.test(platform) ? platform : 'connection',
    reason: reasonCode(result.note),
    reconnectUrlPath: `/p/${projectId}/integrations`,
  };
  const recipients = [
    ...(alertTo ? [{ to: alertTo, locale: 'en' as const }] : []),
    ...clientUsers.map((u) => ({ to: u.email, locale: u.locale })),
  ];
  let i = 0;
  for (const r of recipients) {
    await enqueue(
      'email.send',
      { to: r.to, template: 'connection_issue', locale: r.locale, data },
      { singletonKey: `health:${integrationId}:${result.status}:${Date.now()}:${i}` },
    );
    i += 1;
  }
  return true;
}

type Row = {
  id: string;
  platform: string;
  status: HealthState;
  note: string | null;
  lastDataAt: Date | null;
  createdAt: Date;
};

async function readRow(projectId: string, integrationId: string): Promise<Row | null> {
  return withSystem(projectId, async (tx) => {
    const [row] = await tx
      .select({
        id: integrations.id,
        platform: integrations.platform,
        status: integrations.status,
        note: integrations.note,
        lastDataAt: integrations.lastDataAt,
        createdAt: integrations.createdAt,
      })
      .from(integrations)
      .where(eq(integrations.id, integrationId));
    return row ?? null;
  });
}

/**
 * One pass over every connection. Counts only: the log line must not carry a client name or a token.
 */
export async function checkIntegrationHealth(
  deps: HealthCheckDeps,
): Promise<{ checked: number; changed: number; alerted: number }> {
  const now = deps.now ?? new Date();
  const enqueue = deps.enqueue ?? defaultEnqueue;
  const alertTo = deps.alertTo === undefined ? (getEmailEnv().ALERT_EMAIL ?? null) : deps.alertTo;
  const list = deps.adapters ?? registryAdapters;
  const byPlatform = new Map(list.map((a) => [a.platform, a]));
  const clients = await withSystem(null, (tx) => tx.select({ id: projects.id }).from(projects));

  let checked = 0;
  let changed = 0;
  let alerted = 0;

  for (const { id: projectId } of clients) {
    if (deps.only && deps.only.projectId !== projectId) continue;
    const rows = await withSystem(projectId, (tx) =>
      tx
        .select({
          id: integrations.id,
          platform: integrations.platform,
          status: integrations.status,
          note: integrations.note,
          lastDataAt: integrations.lastDataAt,
          createdAt: integrations.createdAt,
        })
        .from(integrations),
    );
    for (const row of rows) {
      const adapter = byPlatform.get(row.platform as LeadAdapter['platform']);
      if (!adapter?.health) continue;
      checked += 1;
      try {
        const outcome = await checkOne(projectId, row, adapter, deps.cfg, now, deps.refresh);
        if (!outcome) continue;
        changed += 1;
        await withSystem(projectId, async (tx) => {
          await tx
            .update(integrations)
            .set({ status: outcome.status, note: outcome.note, updatedAt: now })
            .where(eq(integrations.id, row.id));
          await audit(tx, {
            actor: { kind: 'system' },
            action: 'integration.health_changed',
            projectId,
            entity: 'integration',
            entityId: row.id,
            meta: { from: outcome.from, to: outcome.status, platform: row.platform },
          });
          await emitChange(tx, 'health', projectId, row.id);
        });
        if (outcome.alert) {
          const sent = await alertConnection(
            projectId,
            row.id,
            row.platform,
            outcome,
            enqueue,
            alertTo,
          );
          if (sent) alerted += 1;
        }
      } catch (err) {
        await reportError({
          source: 'job',
          fingerprint: `integration.health:${row.platform}`,
          message: err instanceof Error ? err.name : 'health check failed',
          context: { platform: row.platform },
        });
      }
    }
  }
  return { checked, changed, alerted };
}

async function checkOne(
  projectId: string,
  row: Row,
  adapter: LeadAdapter,
  cfg: ConnectConfig,
  now: Date,
  refresh: boolean | undefined,
): Promise<(Result & { from: HealthState; alert: boolean }) | null> {
  const ref = { projectId, integrationId: row.id };
  let probed: Result | null = null;
  if (adapter.refresh && (await refreshDue(row.id, refresh))) {
    probed = norm(await adapter.refresh(ref, cfg));
  }
  const health = adapter.health;
  if (!health) return null;
  let result = norm(await health(ref, cfg, now));
  if (probed) {
    // health() keeps a stored access failure (google_access and the same notes) until a probe
    // clears it. Taking the worst of the two would leave the connection Broken after a good probe.
    // Any other health() result still wins when it is worse, so a token expiry the probe did not
    // see is not dropped.
    const stickyAccess =
      result.status === 'broken' && result.note != null && ACCESS_NOTES.has(result.note);
    result = stickyAccess ? probed : worstOf([result, probed]);
  }

  if (row.platform !== 'whatsapp') {
    const extra: Result[] = [];
    if (result.status === 'connected' || result.status === 'needs_attention') {
      extra.push(quietHealth(row.lastDataAt, row.createdAt, now));
      if (
        adapter.webhookProvider &&
        (await webhookTrouble(projectId, adapter.webhookProvider, now))
      ) {
        extra.push({ status: 'needs_attention', note: 'webhook_errors' });
      }
    }
    if (extra.length > 0) result = worstOf([result, ...extra]);
  }

  // Re-read after a probe: WhatsApp's refresh writes the row (and alerts) itself.
  const current = probed ? ((await readRow(projectId, row.id)) ?? row) : row;
  if (current.status === result.status && (current.note ?? null) === result.note) return null;
  const worse = result.status === 'needs_attention' || result.status === 'broken';
  return { ...result, from: current.status, alert: worse && current.status !== result.status };
}

/** Worst state per platform, for GET /health. `not_connected` is omitted. No client id. */
export async function integrationStates(): Promise<Partial<Record<Source, HealthState>>> {
  const worst = new Map<Source, HealthState>();
  const clients = await withSystem(null, (tx) => tx.select({ id: projects.id }).from(projects));
  for (const { id: projectId } of clients) {
    const rows = await withSystem(projectId, (tx) =>
      tx
        .select({ platform: integrations.platform, status: integrations.status })
        .from(integrations),
    );
    for (const row of rows) {
      const parsed = source.safeParse(row.platform);
      if (!parsed.success) continue;
      const prev = worst.get(parsed.data);
      if (!prev || RANK[row.status] < RANK[prev]) worst.set(parsed.data, row.status);
    }
  }
  const out: Partial<Record<Source, HealthState>> = {};
  for (const [platform, status] of worst) {
    if (status !== 'not_connected') out[platform] = status;
  }
  return out;
}

/** Newest stored webhook, or null. The payload stays in the table. */
export async function latestWebhookAt(): Promise<string | null> {
  const res = await withSystem(null, (tx) =>
    tx.execute<{ at: Date | string | null }>(
      sql`select max(received_at) as at from webhook_events`,
    ),
  );
  const at = res.rows[0]?.at;
  if (!at) return null;
  const date = at instanceof Date ? at : new Date(at);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}
