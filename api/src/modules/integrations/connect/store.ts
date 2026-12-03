import { and, eq } from 'drizzle-orm';
import { type Keyring, openToken, sealToken } from '../../../lib/crypto/index.ts';
import type { Tx } from '../../../lib/tenant/index.ts';
import type { OauthPlatform } from '../_shared/adapter.ts';
import { integrations, integrationTokens } from '../hub/schema.ts';

// Shared by the Meta and Google adapters: the one `integrations` row per client and platform, and sealed tokens bound
// to their own row (a value copied to another row or client does not open). Callers run inside `withSystem(projectId)`.

export const aadOf = (projectId: string, integrationId: string, accountRef: string): string =>
  `integration_tokens:${projectId}:${integrationId}:${accountRef}`;

export type IntegrationRow = typeof integrations.$inferSelect;

export async function findIntegration(
  tx: Tx,
  projectId: string,
  platform: OauthPlatform | 'meta_capi',
): Promise<IntegrationRow | undefined> {
  const [row] = await tx
    .select()
    .from(integrations)
    .where(and(eq(integrations.projectId, projectId), eq(integrations.platform, platform)));
  return row;
}

/** Creates the row when missing (status unchanged when it exists). */
export async function ensureIntegration(
  tx: Tx,
  projectId: string,
  platform: OauthPlatform | 'meta_capi',
  mode: IntegrationRow['mode'],
): Promise<IntegrationRow> {
  const existing = await findIntegration(tx, projectId, platform);
  if (existing) return existing;
  const [row] = await tx.insert(integrations).values({ projectId, platform, mode }).returning();
  if (!row) throw new Error('integration insert returned nothing');
  return row;
}

export async function putToken(
  tx: Tx,
  ring: Keyring,
  o: {
    projectId: string;
    integrationId: string;
    accountRef: string;
    value: string;
    expiresAt: Date | null;
  },
): Promise<void> {
  const sealed = sealToken(ring, o.value, aadOf(o.projectId, o.integrationId, o.accountRef));
  await tx
    .insert(integrationTokens)
    .values({
      projectId: o.projectId,
      integrationId: o.integrationId,
      accountRef: o.accountRef,
      encValue: sealed.encValue,
      keyId: sealed.keyId,
      expiresAt: o.expiresAt,
    })
    .onConflictDoUpdate({
      target: [integrationTokens.integrationId, integrationTokens.accountRef],
      set: { encValue: sealed.encValue, keyId: sealed.keyId, expiresAt: o.expiresAt },
    });
}

export async function getToken(
  tx: Tx,
  ring: Keyring,
  o: { projectId: string; integrationId: string; accountRef: string },
): Promise<{ value: string; expiresAt: Date | null } | null> {
  const [row] = await tx
    .select()
    .from(integrationTokens)
    .where(
      and(
        eq(integrationTokens.integrationId, o.integrationId),
        eq(integrationTokens.accountRef, o.accountRef),
      ),
    );
  if (!row) return null;
  const value = openToken(
    ring,
    { encValue: row.encValue, keyId: row.keyId },
    aadOf(o.projectId, o.integrationId, o.accountRef),
  );
  return { value, expiresAt: row.expiresAt };
}
