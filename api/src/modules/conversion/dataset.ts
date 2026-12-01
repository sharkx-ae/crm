import { and, eq, ne } from 'drizzle-orm';
import type { MetaDatasetResponse, SaveMetaDatasetRequest } from '../../contracts/conversion.ts';
import { getCryptoEnv } from '../../lib/env.ts';
import { AppError } from '../../lib/errors/index.ts';
import type { ResolvedSession } from '../../lib/http/route.ts';
import { withSystem, withTenant } from '../../lib/tenant/index.ts';
import { audit } from '../audit/index.ts';
import { actorOf } from '../auth/actor.ts';
import { ensureIntegration, putToken } from '../integrations/connect/store.ts';
import { integrations, integrationTokens } from '../integrations/hub/schema.ts';
import { assertCan } from '../leads/access.ts';
import { projects } from '../projects/schema.ts';

// Where a client's Meta dataset (Pixel) lives (F11a; the settings form that calls this is F11b).
// One `integrations` row per client with platform `meta_capi` (the hub lists only its fixed adapters, so the row is
// invisible there, and the Lead Ads code never touches it). The dataset id is the token row's `account_ref` (not a
// secret); the dataset access token, generated in Meta Events Manager, is sealed in `integration_tokens` like every
// other token. The token is write-only: no read path, log line or audit row ever carries it.

export async function saveMetaDataset(
  session: ResolvedSession,
  projectId: string,
  input: SaveMetaDatasetRequest,
): Promise<MetaDatasetResponse> {
  assertCan(session, 'conversion.manage', projectId);
  const ring = getCryptoEnv();
  if (!ring) throw new AppError('INTEGRATION_ERROR', { details: { reason: 'not_configured' } });

  // A staff session passes can() for any project id, so an unknown one ends as 404, not a foreign-key error.
  await withTenant(session, async (tx) => {
    const [p] = await tx
      .select({ id: projects.id })
      .from(projects)
      .where(eq(projects.id, projectId));
    if (!p) throw new AppError('NOT_FOUND');
  });

  // integration_tokens is readable by the system role only (client_access none, revoked from app_user).
  return withSystem(projectId, async (tx) => {
    const row = await ensureIntegration(tx, projectId, 'meta_capi', 'live');
    await putToken(tx, ring, {
      projectId,
      integrationId: row.id,
      accountRef: input.datasetId,
      value: input.accessToken,
      expiresAt: null,
    });
    // One dataset per client: a replaced dataset's token goes.
    await tx
      .delete(integrationTokens)
      .where(
        and(
          eq(integrationTokens.integrationId, row.id),
          ne(integrationTokens.accountRef, input.datasetId),
        ),
      );
    await tx
      .update(integrations)
      .set({ accountLabel: input.datasetId, mode: 'live' })
      .where(eq(integrations.id, row.id));
    await audit(tx, {
      actor: actorOf(session),
      action: 'conversion.dataset_saved',
      projectId,
      entity: 'integration',
      entityId: row.id,
      meta: { platform: 'meta_capi', datasetId: input.datasetId },
    });
    return { configured: true as const, datasetId: input.datasetId };
  });
}
