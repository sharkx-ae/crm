import { eq } from 'drizzle-orm';
import type { ResolvedSession } from '../../../lib/http/route.ts';
import { emitChange, type Tx, withSystem } from '../../../lib/tenant/index.ts';
import { audit } from '../../audit/index.ts';
import { actorOf } from '../../auth/actor.ts';
import { leadForms } from '../../leads/schema.ts';
import type { AdapterLog } from '../_shared/adapter.ts';
import type { ConnectConfig } from '../connect/config.ts';
import { findIntegration, type IntegrationRow } from '../connect/store.ts';
import { integrations, integrationTokens } from '../hub/schema.ts';

// R4 · LinkedIn disconnect. LinkedIn's docs describe no token-revoke call, so nothing is sent. Deleting the sealed
// secret and the poll cursor is what stops the next poll. The database change is one transaction. The audit carries
// counts only. A second call finds nothing and still writes its one audit row.

const lockIntegration = async (tx: Tx, row: IntegrationRow): Promise<IntegrationRow> => {
  const [fresh] = await tx
    .select()
    .from(integrations)
    .where(eq(integrations.id, row.id))
    .for('update');
  return fresh ?? row;
};

/**
 * Takes the connection apart. The hub has already checked `can('integration.manage')`. Idempotent: a second call
 * finds nothing and still writes the one audit row.
 */
export async function linkedinDisconnect(
  session: ResolvedSession,
  projectId: string,
  _cfg: ConnectConfig,
  _log: AdapterLog,
): Promise<{ pages: number; forms: number }> {
  return withSystem(projectId, async (tx) => {
    const row = await findIntegration(tx, projectId, 'linkedin');
    if (!row) {
      await audit(tx, {
        actor: actorOf(session),
        action: 'integration.disconnected',
        projectId,
        entity: 'integration',
        meta: { platform: 'linkedin', pages: 0, forms: 0 },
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
      meta: { platform: 'linkedin', pages: 0, forms: removedForms.length },
    });
    await emitChange(tx, 'health', projectId, integration.id);
    return { pages: 0, forms: removedForms.length };
  });
}
