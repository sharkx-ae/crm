import { eq } from 'drizzle-orm';
import type { z } from 'zod';
import type { waSyncState } from '../../contracts/common.ts';
import { emitChange, type Tx } from '../../lib/tenant/index.ts';
import { audit } from '../audit/index.ts';
import { waNumbers } from './schema.ts';

// F3b (plan §7.3): the one place that changes a number's history-sync columns, so every change is audited and reaches
// the hub. Runs inside the caller's `withSystem(projectId)` transaction. The audit row carries ids and codes only.

type SyncState = z.infer<typeof waSyncState>;

export type SyncChange = {
  from: SyncState;
  to: SyncState;
  /** The percentage after the change (never lower than before: chunks can arrive out of order). */
  pct: number;
  stateChanged: boolean;
  pctChanged: boolean;
};

export type SyncPatch = {
  /** The new state, or a function of the current one (a late chunk only moves `none`/`missed` to `syncing`). */
  to?: SyncState | ((from: SyncState) => SyncState);
  /** Progress 0..100; the stored value only ever goes up. */
  pct?: number | null;
  /** A history chunk was just processed: restarts the stall clock. */
  chunk?: boolean;
  /** Request markers (§7.9). */
  contactsAcceptedAt?: Date;
  historyAcceptedAt?: Date;
  /** A request is about to go out (a date), or Meta definitely refused it (the earlier value: not a repeat any more). */
  attemptAt?: Date | null;
};

/**
 * Applies the patch to one number. A state change writes one `wa_number.sync_changed` audit row; a state or progress
 * change writes one `health` feed row, so the hub refreshes (a chunk that changes nothing writes nothing).
 */
export async function setSyncState(
  tx: Tx,
  projectId: string,
  numberId: string,
  patch: SyncPatch,
): Promise<SyncChange | null> {
  const [row] = await tx
    .select({ state: waNumbers.syncState, pct: waNumbers.syncPct })
    .from(waNumbers)
    .where(eq(waNumbers.id, numberId))
    // Not FOR UPDATE: storing a chat holds the foreign key's KEY SHARE lock on this row, so two imports would deadlock.
    .for('no key update');
  if (!row) return null;

  const to = typeof patch.to === 'function' ? patch.to(row.state) : (patch.to ?? row.state);
  const pct =
    patch.pct === undefined || patch.pct === null
      ? row.pct
      : Math.min(100, Math.max(row.pct, Math.trunc(patch.pct)));

  const set: Partial<typeof waNumbers.$inferInsert> = {};
  if (to !== row.state) set.syncState = to;
  if (pct !== row.pct) set.syncPct = pct;
  if (patch.chunk) set.syncLastChunkAt = new Date();
  if (patch.contactsAcceptedAt) set.syncContactsAt = patch.contactsAcceptedAt;
  if (patch.historyAcceptedAt) set.syncHistoryAt = patch.historyAcceptedAt;
  if (patch.attemptAt !== undefined) set.syncAttemptAt = patch.attemptAt;
  if (Object.keys(set).length > 0) {
    await tx.update(waNumbers).set(set).where(eq(waNumbers.id, numberId));
  }

  const change: SyncChange = {
    from: row.state,
    to,
    pct,
    stateChanged: to !== row.state,
    pctChanged: pct !== row.pct,
  };
  if (change.stateChanged) {
    await audit(tx, {
      actor: { kind: 'system' },
      action: 'wa_number.sync_changed',
      projectId,
      entity: 'wa_number',
      entityId: numberId,
      meta: { from: row.state, to, pct },
    });
  }
  if (change.stateChanged || change.pctChanged) {
    await emitChange(tx, 'health', projectId, numberId);
  }
  return change;
}
