import type { Keyring } from '../../../lib/crypto/index.ts';
import type { Tx } from '../../../lib/tenant/index.ts';
import { getToken, putToken } from '../connect/store.ts';

// F9b · what every polled platform shares (plan §2). Pure and small: the window, the stored cursor, and a loop in which one
// bad form or lead never stops the others. The platform calls and the database reads belong to the caller.

/** Leads a platform indexes late, and clock skew between us and it, are caught by reading a little before the cursor. */
export const POLL_OVERLAP_MS = 60 * 60_000;
/** The furthest back one run looks: a long outage is backfilled up to here. */
export const MAX_BACKFILL_MS = 14 * 86_400_000;
/** How often `lead.poll.sweep` queues a poll. */
export const SWEEP_PERIOD_MS = 15 * 60_000;
/**
 * One run reads its window in slices of at most this long, so a long gap is read step by step: the cursor moves after each
 * slice that was read in full, and a slice that is too big or fails stops there instead of losing what lies beyond it.
 */
export const SLICE_MS = 86_400_000;
/** Each slice starts this long before the end of the one before it: a platform's "after"/"before" edges are not known to agree. */
export const SLICE_OVERLAP_MS = 60_000;
/** `integration_tokens.account_ref` of the sealed cursor (an ISO time: not a secret, but the table is system-only anyway). */
export const CURSOR_REF = 'poll_cursor';

/**
 * The time range one run asks for. `cursor` is the end of the last complete run (null for a first run). Never before the
 * connection existed, never more than 14 days back. `backfill` is true when the cursor is old enough that this run is
 * filling a gap (more than two sweep periods, 30 minutes, behind: one period is a normal run, a second is a late one).
 */
export function pollWindow(o: { cursor: Date | null; createdAt: Date; now: Date }): {
  from: Date;
  to: Date;
  backfill: boolean;
} {
  const floor = Math.max(o.createdAt.getTime(), o.now.getTime() - MAX_BACKFILL_MS);
  const from = o.cursor ? Math.max(o.cursor.getTime() - POLL_OVERLAP_MS, floor) : floor;
  const behind = o.cursor ? o.now.getTime() - o.cursor.getTime() : 0;
  return { from: new Date(from), to: o.now, backfill: behind > 2 * SWEEP_PERIOD_MS };
}

/**
 * The window cut into consecutive slices of at most `SLICE_MS` (always at least one). Each slice after the first starts one
 * overlap early; the last one ends at `to`.
 */
export function sliceWindow(
  w: { from: Date; to: Date },
  sliceMs: number = SLICE_MS,
): { from: Date; to: Date }[] {
  const out: { from: Date; to: Date }[] = [];
  let start = w.from.getTime();
  const end = w.to.getTime();
  do {
    const stop = Math.min(start + sliceMs, end);
    out.push({
      from: new Date(out.length === 0 ? start : start - SLICE_OVERLAP_MS),
      to: new Date(stop),
    });
    start = stop;
  } while (start < end);
  return out;
}

type Ref = { projectId: string; integrationId: string };

export async function readCursor(tx: Tx, ring: Keyring, ref: Ref): Promise<Date | null> {
  const t = await getToken(tx, ring, { ...ref, accountRef: CURSOR_REF });
  if (!t) return null;
  const d = new Date(t.value);
  return Number.isNaN(d.getTime()) ? null : d;
}

export async function writeCursor(tx: Tx, ring: Keyring, ref: Ref, at: Date): Promise<void> {
  await putToken(tx, ring, {
    ...ref,
    accountRef: CURSOR_REF,
    value: at.toISOString(),
    expiresAt: null,
  });
}

export type Skips = Record<string, number>;
export const noteOf = (skipped: Skips): string | null => {
  const parts = Object.entries(skipped).map(([k, n]) => `${k}:${n}`);
  return parts.length > 0 ? parts.join(',') : null;
};

export type PollOutcome = {
  ingested: number;
  skipped: Skips;
  /** The first transient error: the caller throws it AFTER the loop, so the job retries and the cursor stays. */
  transient: unknown | null;
  /** A refused token: nothing else would work, the loop stopped. */
  stopped: boolean;
};

/**
 * One loop over `units` (a form, or the whole account). A unit that fails transiently is remembered and the loop goes on;
 * a refused token stops it; any other platform refusal is counted and skipped. A lead the ingest refuses is counted and
 * skipped. Anything `classify` throws (a database fault) ends the run and is retried by the queue.
 */
export async function pollForms<U, L>(o: {
  units: U[];
  /** The leads of one unit, and `incomplete` (a reason) when the platform had more than could be read: they are ingested, the unit counts as unfinished. */
  fetch(unit: U): Promise<{ items: L[]; incomplete?: string }>;
  ingest(lead: L): Promise<{ created: boolean }>;
  isTransient(err: unknown): boolean;
  /** Turns a non-transient failure into a skip reason (`stop` for a refused token). Throws what must not be swallowed. */
  classify(err: unknown, at: 'unit' | 'lead'): Promise<{ why: string; stop?: boolean }>;
}): Promise<PollOutcome> {
  const skipped: Skips = {};
  const skip = (why: string) => {
    skipped[why] = (skipped[why] ?? 0) + 1;
  };
  let ingested = 0;
  let transient: unknown | null = null;
  for (const unit of o.units) {
    let leads: L[];
    try {
      const got = await o.fetch(unit);
      leads = got.items;
      if (got.incomplete) skip(got.incomplete);
    } catch (err) {
      if (o.isTransient(err)) {
        transient ??= err;
        skip('unavailable');
        continue;
      }
      const r = await o.classify(err, 'unit');
      skip(r.why);
      if (r.stop) return { ingested, skipped, transient, stopped: true };
      continue;
    }
    for (const lead of leads) {
      try {
        if ((await o.ingest(lead)).created) ingested += 1;
      } catch (err) {
        if (o.isTransient(err)) {
          transient ??= err;
          skip('unavailable');
          continue;
        }
        const r = await o.classify(err, 'lead');
        skip(r.why);
        if (r.stop) return { ingested, skipped, transient, stopped: true };
      }
    }
  }
  return { ingested, skipped, transient, stopped: false };
}
