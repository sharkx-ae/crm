import { eq } from 'drizzle-orm';
import { AppError } from '../../../lib/errors/index.ts';
import type { ResolvedSession } from '../../../lib/http/route.ts';
import { emitChange, type Tx, withSystem } from '../../../lib/tenant/index.ts';
import { audit } from '../../audit/index.ts';
import { actorOf } from '../../auth/actor.ts';
import { leadForms } from '../../leads/schema.ts';
import type { AdapterLog } from '../_shared/adapter.ts';
import type { ConnectConfig } from '../connect/config.ts';
import { findIntegration, getToken, type IntegrationRow } from '../connect/store.ts';
import { integrations, integrationTokens } from '../hub/schema.ts';
import { listLeadSubscriptions, revokeAccessToken, TiktokError, unsubscribeLead } from './api.ts';
import { OAUTH_REF, openSecret, type TiktokSecret } from './service.ts';

// R4 · TikTok disconnect. The lead subscription is cancelled first: a failure leaves the secret and the forms, so a
// live webhook is not left without the token that reads its leads. Revoking the access token is best effort and runs
// only after unsubscribe succeeded. The database change is one transaction after that. The audit carries counts only.

const lockIntegration = async (tx: Tx, row: IntegrationRow): Promise<IntegrationRow> => {
  const [fresh] = await tx
    .select()
    .from(integrations)
    .where(eq(integrations.id, row.id))
    .for('update');
  return fresh ?? row;
};

const unavailable = (log: AdapterLog): never => {
  log.warn(
    { route: 'tiktok.disconnect', reason: 'tiktok_unavailable' },
    'tiktok unsubscribe failed',
  );
  throw new AppError('INTEGRATION_ERROR', { details: { reason: 'tiktok_unavailable' } });
};

/**
 * Takes the connection apart. The hub has already checked `can('integration.manage')`. Idempotent: a second call
 * finds nothing and still writes the one audit row.
 */
export async function tiktokDisconnect(
  session: ResolvedSession,
  projectId: string,
  cfg: ConnectConfig,
  log: AdapterLog,
): Promise<{ pages: number; forms: number }> {
  const found = await withSystem(projectId, async (tx) => {
    const integration = await findIntegration(tx, projectId, 'tiktok');
    if (!integration || !cfg.ring) return { secret: null as TiktokSecret | null };
    const tok = await getToken(tx, cfg.ring, {
      projectId,
      integrationId: integration.id,
      accountRef: OAUTH_REF,
    });
    return { secret: tok ? openSecret(tok.value) : null };
  });
  const secret = found.secret;
  const advertiserId = secret?.advertiserId ?? null;
  const app = cfg.tiktok;

  if (advertiserId) {
    if (!app || !secret) {
      log.warn(
        { route: 'tiktok.disconnect', reason: 'tiktok_unavailable' },
        'tiktok unsubscribe failed',
      );
      throw new AppError('INTEGRATION_ERROR', { details: { reason: 'tiktok_unavailable' } });
    }
    const callback = `${cfg.apiUrl}/webhooks/tiktok`;
    try {
      const subs = await listLeadSubscriptions(app, secret.token);
      const ours = [];
      for (const sub of subs) {
        if (sub.callbackUrl !== callback) continue;
        if (!sub.advertiserId) throw new TiktokError('unavailable');
        if (sub.advertiserId === advertiserId) ours.push(sub);
      }
      for (const sub of ours) await unsubscribeLead(app, secret.token, sub.subscriptionId);
    } catch (err) {
      if (!(err instanceof TiktokError)) throw err;
      unavailable(log);
    }
  }

  if (secret?.token && app) {
    try {
      await revokeAccessToken(app, secret.token);
    } catch {
      log.warn({ route: 'tiktok.disconnect', reason: 'revoke_failed' }, 'tiktok revoke failed');
    }
  }

  return withSystem(projectId, async (tx) => {
    const row = await findIntegration(tx, projectId, 'tiktok');
    if (!row) {
      await audit(tx, {
        actor: actorOf(session),
        action: 'integration.disconnected',
        projectId,
        entity: 'integration',
        meta: { platform: 'tiktok', pages: 0, forms: 0 },
      });
      return { pages: 0, forms: 0 };
    }
    const integration = await lockIntegration(tx, row);
    const removedForms = await tx
      .delete(leadForms)
      .where(eq(leadForms.integrationId, integration.id))
      .returning({ id: leadForms.id });
    await tx.delete(integrationTokens).where(eq(integrationTokens.integrationId, integration.id));
    await tx
      .update(integrations)
      .set({
        status: 'not_connected',
        accountLabel: null,
        note: null,
        updatedAt: new Date(),
      })
      .where(eq(integrations.id, integration.id));
    await audit(tx, {
      actor: actorOf(session),
      action: 'integration.disconnected',
      projectId,
      entity: 'integration',
      entityId: integration.id,
      meta: { platform: 'tiktok', pages: 0, forms: removedForms.length },
    });
    await emitChange(tx, 'health', projectId, integration.id);
    return { pages: 0, forms: removedForms.length };
  });
}
