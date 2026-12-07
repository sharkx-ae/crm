import { and, eq, ne } from 'drizzle-orm';
import { emitChange, type Tx, withSystem } from '../../../lib/tenant/index.ts';
import { leadForms } from '../../leads/schema.ts';
import { integrations } from '../hub/schema.ts';

// F9a: small writes every lead adapter repeats (moved from meta/service.ts and google/service.ts, unchanged).

export const isUniqueViolation = (err: unknown): boolean => {
  const e = err as { code?: string; cause?: { code?: string } } | null;
  return e?.code === '23505' || e?.cause?.code === '23505';
};

/** A lead arrived: the hub card's "last lead" time. */
export async function touchLastData(projectId: string, integrationId: string): Promise<void> {
  await withSystem(projectId, (tx) =>
    tx
      .update(integrations)
      .set({ lastDataAt: new Date() })
      .where(eq(integrations.id, integrationId)),
  );
}

/** The platform refused our token for good: the card says Reconnect. `note` is a code, never a message from the platform. */
export async function markBroken(
  projectId: string,
  integrationId: string,
  note: string,
): Promise<void> {
  await withSystem(projectId, async (tx) => {
    // A connection that was taken apart (Disconnect) has no token left to be refused: a lead that was already in flight
    // when it happened must not turn the card into "Broken" (L6).
    const hit = await tx
      .update(integrations)
      .set({ status: 'broken', note, updatedAt: new Date() })
      .where(and(eq(integrations.id, integrationId), ne(integrations.status, 'not_connected')))
      .returning({ id: integrations.id });
    if (hit.length > 0) await emitChange(tx, 'health', projectId, integrationId);
  });
}

export type NewLeadForm = {
  externalFormId: string;
  name: string;
  mapping: Record<string, string>;
};

/**
 * Inserts lead forms for one integration, each in its own savepoint. `form_taken` when another client already holds an
 * id (hidden from here by RLS, but the global unique key on `external_form_id` still refuses it); nothing about that
 * client is revealed. Run it inside `withSystem(projectId)`: the caller decides what a `form_taken` means.
 */
export async function addLeadForms(
  tx: Tx,
  o: { projectId: string; integrationId: string; forms: NewLeadForm[] },
): Promise<'ok' | 'form_taken'> {
  for (const f of o.forms) {
    try {
      await tx.transaction(async (sp) => {
        await sp.insert(leadForms).values({
          projectId: o.projectId,
          integrationId: o.integrationId,
          externalFormId: f.externalFormId,
          name: f.name,
          mapping: f.mapping,
        });
      });
    } catch (err) {
      if (isUniqueViolation(err)) return 'form_taken';
      throw err;
    }
  }
  return 'ok';
}
