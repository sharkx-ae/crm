import { and, eq, gt, lt, sql } from 'drizzle-orm';
import { emitChange, type Tx } from '../../lib/tenant/index.ts';
import { waMessages, waOrphanStatuses } from './schema.ts';
import { failureOf } from './send-errors.ts';

// R8 S1: delivery receipts for messages staff sent from the CRM. `statuses[]` in the `messages` webhook names the wamid.
// Forward only (sent < delivered < read), safe against duplicates and out-of-order delivery. `failed` records the mapped
// reason and never overrides a delivered or read message. Rows that are not `crm` rows are never touched.

export type ParsedStatus = {
  wamid: string;
  status: 'sent' | 'delivered' | 'read' | 'failed';
  /** Meta's first error code on a `failed` status; mapped on write, never stored raw. */
  code: number | null;
};

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

export function parseStatuses(value: Record<string, unknown>): ParsedStatus[] {
  const out: ParsedStatus[] = [];
  const list = Array.isArray(value.statuses) ? value.statuses : [];
  for (const raw of list) {
    if (!isRecord(raw)) continue;
    const id =
      typeof raw.id === 'string' && raw.id.length > 0 && raw.id.length <= 512 ? raw.id : null;
    const s = raw.status;
    if (!id || (s !== 'sent' && s !== 'delivered' && s !== 'read' && s !== 'failed')) continue;
    const first = Array.isArray(raw.errors) ? raw.errors[0] : undefined;
    const code = isRecord(first) && typeof first.code === 'number' ? first.code : null;
    out.push({ wamid: id, status: s, code });
  }
  return out;
}

const RANK_SQL = sql`case ${waMessages.status} when 'pending' then 0 when 'sent' then 1 when 'delivered' then 2 when 'read' then 3 else -1 end`;
const RANK = { sent: 1, delivered: 2, read: 3 } as const;

/** One lock per message id, taken by the receipt and by the job that stores the id: they can never interleave. */
export const lockWamid = (tx: Tx, wamid: string) =>
  tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`wamid:${wamid}`}, 0))`);

/** Orphans older than this are dropped: a message is stored within seconds, so a receipt that waited longer is not ours. */
const ORPHAN_TTL_MS = 60 * 60_000;

/** The one UPDATE of a receipt. Returns whether a row changed. */
async function applyToRow(tx: Tx, projectId: string, st: ParsedStatus): Promise<boolean> {
  const now = new Date();
  if (st.status === 'failed') {
    const rows = await tx
      .update(waMessages)
      .set({ status: 'failed', errorCode: failureOf(st.code), statusAt: now })
      .where(
        and(
          eq(waMessages.projectId, projectId),
          eq(waMessages.waMessageId, st.wamid),
          eq(waMessages.origin, 'crm'),
          sql`${waMessages.status} in ('pending', 'sent')`,
        ),
      )
      .returning({ conversationId: waMessages.conversationId });
    const first = rows[0];
    if (first) await emitChange(tx, 'message', projectId, first.conversationId);
    return rows.length > 0;
  }
  const rows = await tx
    .update(waMessages)
    .set({ status: st.status, statusAt: now, errorCode: null })
    .where(
      and(
        eq(waMessages.projectId, projectId),
        eq(waMessages.waMessageId, st.wamid),
        eq(waMessages.origin, 'crm'),
        sql`(${RANK_SQL}) < ${RANK[st.status]}`,
      ),
    )
    .returning({ conversationId: waMessages.conversationId });
  const first = rows[0];
  if (first) await emitChange(tx, 'message', projectId, first.conversationId);
  return rows.length > 0;
}

/**
 * Applies one receipt inside the caller's `withSystem(projectId)` transaction. Returns whether a row changed.
 * A receipt that matches nothing while a staff reply is still waiting for its id is kept (`wa_orphan_statuses`) and
 * applied by the send job the moment it stores the id, so an early "delivered" or "read" is not lost.
 */
export async function applyStatusTx(tx: Tx, projectId: string, st: ParsedStatus): Promise<boolean> {
  await lockWamid(tx, st.wamid);
  if (await applyToRow(tx, projectId, st)) return true;
  const [waiting] = await tx
    .select({ id: waMessages.id })
    .from(waMessages)
    .where(
      and(
        eq(waMessages.projectId, projectId),
        eq(waMessages.origin, 'crm'),
        eq(waMessages.status, 'pending'),
        gt(waMessages.createdAt, new Date(Date.now() - ORPHAN_TTL_MS)),
      ),
    )
    .limit(1);
  if (!waiting) return false;
  await tx
    .insert(waOrphanStatuses)
    .values({ projectId, waMessageId: st.wamid, status: st.status, code: st.code })
    .onConflictDoNothing();
  await tx
    .delete(waOrphanStatuses)
    .where(
      and(
        eq(waOrphanStatuses.projectId, projectId),
        lt(waOrphanStatuses.createdAt, new Date(Date.now() - ORPHAN_TTL_MS)),
      ),
    );
  return false;
}

/**
 * The send job calls this right after storing Meta's id (same transaction, after `lockWamid`): applies the receipts that
 * came early, lowest rank first so the highest wins, then removes them.
 */
export async function applyOrphansTx(tx: Tx, projectId: string, wamid: string): Promise<void> {
  const rows = await tx
    .select({ status: waOrphanStatuses.status, code: waOrphanStatuses.code })
    .from(waOrphanStatuses)
    .where(and(eq(waOrphanStatuses.projectId, projectId), eq(waOrphanStatuses.waMessageId, wamid)));
  const order = { sent: 0, delivered: 1, read: 2, failed: 3 } as const;
  for (const r of [...rows].sort((a, b) => order[a.status] - order[b.status])) {
    await applyToRow(tx, projectId, { wamid, status: r.status, code: r.code });
  }
  if (rows.length > 0) {
    await tx
      .delete(waOrphanStatuses)
      .where(
        and(eq(waOrphanStatuses.projectId, projectId), eq(waOrphanStatuses.waMessageId, wamid)),
      );
  }
}
