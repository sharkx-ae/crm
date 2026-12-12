import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { withSystem } from '../../lib/tenant/index.ts';
import { type ObjectHandler, objectHandlers } from './dispatch.ts';

// F3b (plan §5.1): process one stored webhook row. A lease (`claimed_at`) instead of a long transaction: one row can hold
// a thousand changes, and a single transaction would hold the client's project lock for all of them. The handler commits per
// unit (one message, one history thread); the row is finalised in its own last transaction, only after every unit finished
// or was skipped, so a retry re-runs the row and finished units are no-ops (idempotent on the WhatsApp message id).

const LEASE = '15 minutes';
const MAX_ERROR = 200;

const envelope = z.looseObject({ object: z.string(), entry: z.array(z.unknown()) });

export type RowOutcome = {
  status: 'processed' | 'skipped_processed' | 'skipped_claimed' | 'missing';
  /** The `error` column written (null on a clean run); reason codes only. */
  error: string | null;
  counts: Record<string, number>;
};

type Claimed = { id: string; payload: unknown; received_at: Date | string };

/** Takes the lease. Nothing back means: already processed, another worker holds a live lease, or the row was pruned. */
async function claim(id: string): Promise<Claimed | null> {
  const res = await withSystem(null, (tx) =>
    tx.execute<Claimed>(sql`
      UPDATE webhook_events SET claimed_at = now()
      WHERE id = ${id} AND processed_at IS NULL
        AND (claimed_at IS NULL OR claimed_at < now() - ${LEASE}::interval)
      RETURNING id, payload, received_at`),
  );
  return res.rows[0] ?? null;
}

async function state(id: string): Promise<'missing' | 'processed' | 'claimed'> {
  const res = await withSystem(null, (tx) =>
    tx.execute<{ processed: boolean }>(
      sql`SELECT processed_at IS NOT NULL AS processed FROM webhook_events WHERE id = ${id}`,
    ),
  );
  const row = res.rows[0];
  return !row ? 'missing' : row.processed ? 'processed' : 'claimed';
}

/** Lease refresh interval. A thousand-message row must not write claimed_at once per message. */
export const HEARTBEAT_MS = 60_000;

const heartbeat = (id: string) => {
  let lastBeat = Date.now();
  return async (): Promise<void> => {
    const now = Date.now();
    if (now - lastBeat < HEARTBEAT_MS) return;
    lastBeat = now;
    await withSystem(null, (tx) =>
      tx.execute(
        sql`UPDATE webhook_events SET claimed_at = now() WHERE id = ${id} AND processed_at IS NULL`,
      ),
    );
  };
};

async function release(id: string): Promise<void> {
  await withSystem(null, (tx) =>
    tx.execute(
      sql`UPDATE webhook_events SET claimed_at = NULL WHERE id = ${id} AND processed_at IS NULL`,
    ),
  );
}

async function finalise(id: string, projectId: string | null, error: string | null): Promise<void> {
  await withSystem(null, (tx) =>
    tx.execute(sql`
      UPDATE webhook_events
      SET processed_at = now(), project_id = ${projectId}, error = ${error}, claimed_at = NULL
      WHERE id = ${id} AND processed_at IS NULL`),
  );
}

const toText = (codes: string[]): string | null =>
  codes.length === 0 ? null : [...new Set(codes)].join(',').slice(0, MAX_ERROR);

/** `[a-z_]` only, 40 characters: a Meta-supplied name is never stored verbatim. */
const safeName = (s: string): string =>
  s
    .toLowerCase()
    .replace(/[^a-z_]/g, '')
    .slice(0, 40);

/**
 * Claim → dispatch by `object` → finalise. Never throws for a bad body (a row that cannot be understood is closed with a
 * reason code: throwing would only loop). Any thrown error comes from the handler or the database: the lease is released
 * so the queue's retry (or the sweep) can take the row, and the error is rethrown.
 */
export async function processWebhookRow(
  id: string,
  handlers: Map<string, ObjectHandler> = objectHandlers,
): Promise<RowOutcome> {
  const row = await claim(id);
  if (!row) {
    const s = await state(id);
    return {
      status:
        s === 'missing' ? 'missing' : s === 'processed' ? 'skipped_processed' : 'skipped_claimed',
      error: null,
      counts: {},
    };
  }

  const close = async (projectId: string | null, error: string | null, counts = {}) => {
    await finalise(id, projectId, error);
    return { status: 'processed', error, counts } satisfies RowOutcome;
  };

  const parsed = envelope.safeParse(row.payload);
  if (!parsed.success) return close(null, 'bad_envelope');
  const handler = handlers.get(parsed.data.object);
  if (!handler) return close(null, `object_not_handled:${safeName(parsed.data.object)}`);

  try {
    const result = await handler(row.payload, {
      receivedAt: new Date(row.received_at),
      heartbeat: heartbeat(id),
    });
    const projects = [...new Set(result.projectIds)];
    return await close(
      projects.length === 1 ? (projects[0] ?? null) : null,
      toText(result.errors),
      result.counts,
    );
  } catch (err) {
    await release(id).catch(() => undefined); // the original error is the one to surface
    throw err;
  }
}
