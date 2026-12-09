import { eq } from 'drizzle-orm';
import { AppError } from '../../../lib/errors/index.ts';
import type { ResolvedSession } from '../../../lib/http/route.ts';
import { emitChange, type Tx, withSystem } from '../../../lib/tenant/index.ts';
import { audit } from '../../audit/index.ts';
import { actorOf } from '../../auth/actor.ts';
import { leadForms } from '../../leads/schema.ts';
import { OAUTH_REF, openSecret, sealSecret } from '../_shared/account-forms.ts';
import type { AdapterLog } from '../_shared/adapter.ts';
import { LeadApiError } from '../_shared/api-error.ts';
import type { ConnectConfig } from '../connect/config.ts';
import { findIntegration, getToken, type IntegrationRow, putToken } from '../connect/store.ts';
import { integrations, integrationTokens } from '../hub/schema.ts';
import { deleteFormWebhook, listFormWebhooks, RENEW_BEFORE_MS, renewToken } from './api.ts';
import { FORM_PREFIX } from './webhook.ts';

// F9b · Snapchat disconnect. Revoking OAuth does not stop deliveries, so this deletes our webhook at Snap first.
// A webhook whose URL is not ours is left in place (`snapchat_webhook_taken` on save; never deleted here).
// The database change is one transaction after Snap has accepted the delete: the `snap_wh:<form id>` tokens and
// the stored access token, the form rows, status `not_connected`, one audit row. The audit carries counts only,
// never the secret. A Snap outage throws and leaves the secret, so leads already arriving are not dropped.
// Status `broken` is not this path.

const lockIntegration = async (tx: Tx, row: IntegrationRow): Promise<IntegrationRow> => {
  const [fresh] = await tx
    .select()
    .from(integrations)
    .where(eq(integrations.id, row.id))
    .for('update');
  return fresh ?? row;
};

/** The access token, renewed first when it is about to end. Network stays outside any transaction. */
async function accessToken(
  cfg: ConnectConfig,
  projectId: string,
  integrationId: string,
): Promise<string | null> {
  const ring = cfg.ring;
  if (!ring) return null;
  const tok = await withSystem(projectId, (tx) =>
    getToken(tx, ring, { projectId, integrationId, accountRef: OAUTH_REF }),
  );
  if (!tok) return null;
  let secret = openSecret(tok.value);
  const app = cfg.snapchat;
  const now = new Date();
  if (
    app &&
    secret.accessExpiresAt !== null &&
    secret.accessExpiresAt - now.getTime() <= RENEW_BEFORE_MS
  ) {
    if (!secret.refresh) throw new LeadApiError('auth');
    const grant = await renewToken(app, secret.refresh, now);
    secret = {
      ...secret,
      token: grant.accessToken,
      refresh: grant.refreshToken ?? secret.refresh,
      accessExpiresAt: grant.expiresAt,
    };
    await withSystem(projectId, (tx) =>
      putToken(tx, ring, {
        projectId,
        integrationId,
        accountRef: OAUTH_REF,
        value: sealSecret(secret),
        expiresAt: tok.expiresAt,
      }),
    );
  }
  return secret.token;
}

/**
 * Deletes webhooks that point at us. A foreign URL is not deleted. Throws when Snap cannot be asked, so the
 * caller does not remove the sealed secret while deliveries may still be coming.
 */
async function deleteOurWebhooks(
  token: string,
  formIds: string[],
  webhookUrl: string,
): Promise<number> {
  let removed = 0;
  for (const formId of formIds) {
    const hooks = await listFormWebhooks(token, formId);
    for (const hook of hooks) {
      if (hook.webhookUrl !== webhookUrl) continue;
      await deleteFormWebhook(token, hook.integrationId);
      removed += 1;
    }
  }
  return removed;
}

/**
 * Takes the connection apart. The hub has already checked `can('integration.manage')`. Idempotent: a second call
 * finds nothing and still writes the one audit row.
 */
export async function snapchatDisconnect(
  session: ResolvedSession,
  projectId: string,
  cfg: ConnectConfig,
  log: AdapterLog,
): Promise<{ pages: number; forms: number }> {
  const found = await withSystem(projectId, async (tx) => {
    const integration = await findIntegration(tx, projectId, 'snapchat');
    if (!integration) return null;
    const forms = await tx
      .select({ externalFormId: leadForms.externalFormId })
      .from(leadForms)
      .where(eq(leadForms.integrationId, integration.id));
    return { integration, forms };
  });

  const formIds =
    found?.forms.flatMap((f) =>
      f.externalFormId.startsWith(FORM_PREFIX) ? [f.externalFormId.slice(FORM_PREFIX.length)] : [],
    ) ?? [];
  if (found && formIds.length > 0) {
    try {
      const token = await accessToken(cfg, projectId, found.integration.id);
      if (!token) throw new LeadApiError('auth');
      await deleteOurWebhooks(token, formIds, `${cfg.apiUrl}/webhooks/snapchat`);
    } catch (err) {
      if (!(err instanceof LeadApiError)) throw err;
      log.warn(
        { route: 'snapchat.disconnect', reason: err.kind },
        'snapchat webhook delete failed',
      );
      throw new AppError('INTEGRATION_ERROR', { details: { reason: 'snapchat_unavailable' } });
    }
  }

  return withSystem(projectId, async (tx) => {
    const row = await findIntegration(tx, projectId, 'snapchat');
    if (!row) {
      await audit(tx, {
        actor: actorOf(session),
        action: 'integration.disconnected',
        projectId,
        entity: 'integration',
        meta: { platform: 'snapchat', pages: 0, forms: 0 },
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
      meta: { platform: 'snapchat', pages: 0, forms: removedForms.length },
    });
    await emitChange(tx, 'health', projectId, integration.id);
    return { pages: 0, forms: removedForms.length };
  });
}
