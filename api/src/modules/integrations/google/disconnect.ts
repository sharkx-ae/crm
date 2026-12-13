import { eq } from 'drizzle-orm';
import type { ResolvedSession } from '../../../lib/http/route.ts';
import { emitChange, type Tx, withSystem } from '../../../lib/tenant/index.ts';
import { audit } from '../../audit/index.ts';
import { actorOf } from '../../auth/actor.ts';
import { leadForms } from '../../leads/schema.ts';
import type { AdapterLog } from '../_shared/adapter.ts';
import type { ConnectConfig } from '../connect/config.ts';
import { findIntegration, getToken, type IntegrationRow } from '../connect/store.ts';
import { integrations, integrationTokens } from '../hub/schema.ts';
import { revokeRefreshToken } from './oauth.ts';
import { OAUTH_REF } from './service.ts';

// R4 · Google disconnect. Revoking the refresh token is best effort: Google may still post to the webhook URL a person
// pasted into Ads, and deleting the gk: lead_forms row is what makes a later post fail. The database change is one
// transaction after the revoke attempt. The audit carries counts only, never the secret. No integration row is the
// no-op. A row that is still there, with or without a refresh token, still runs the transaction. A second call finds
// no integration row and still writes its one audit row.

const lockIntegration = async (tx: Tx, row: IntegrationRow): Promise<IntegrationRow> => {
  const [fresh] = await tx
    .select()
    .from(integrations)
    .where(eq(integrations.id, row.id))
    .for('update');
  return fresh ?? row;
};

/**
 * Takes the connection apart. The hub has already checked `can('integration.manage')`. Idempotent: no integration
 * row still writes the one audit row. A row with no refresh token still deletes the key.
 */
export async function googleDisconnect(
  session: ResolvedSession,
  projectId: string,
  cfg: ConnectConfig,
  log: AdapterLog,
): Promise<{ pages: number; forms: number }> {
  const found = await withSystem(projectId, async (tx) => {
    const integration = await findIntegration(tx, projectId, 'google');
    if (!integration || !cfg.ring) return { integration, refresh: null as string | null };
    const tok = await getToken(tx, cfg.ring, {
      projectId,
      integrationId: integration.id,
      accountRef: OAUTH_REF,
    });
    return { integration, refresh: tok?.value ?? null };
  });

  if (found.refresh) {
    try {
      await revokeRefreshToken(found.refresh);
    } catch {
      log.warn({ route: 'google.disconnect', reason: 'revoke_failed' }, 'google revoke failed');
    }
  }

  return withSystem(projectId, async (tx) => {
    const row = await findIntegration(tx, projectId, 'google');
    if (!row) {
      await audit(tx, {
        actor: actorOf(session),
        action: 'integration.disconnected',
        projectId,
        entity: 'integration',
        meta: { platform: 'google', pages: 0, forms: 0 },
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
      meta: { platform: 'google', pages: 0, forms: removedForms.length },
    });
    await emitChange(tx, 'health', projectId, integration.id);
    return { pages: 0, forms: removedForms.length };
  });
}
