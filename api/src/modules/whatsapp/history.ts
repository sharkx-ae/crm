import type { RecordMessageInput } from '../../contracts/functions.ts';
import { AppError, reportError } from '../../lib/errors/index.ts';
import { withSystem } from '../../lib/tenant/index.ts';
import { queueMediaFetch } from './media.ts';
import type { Counts, NormalizedMessage, ParsedHistory } from './payload.ts';
import {
  mergeExistingMessageTx,
  type RecordOutcome,
  type recordMessageTx,
} from './record-message.ts';
import type { RoutedNumber } from './route-number.ts';
import { setSyncState } from './sync-state.ts';

// F3b (plan §7.3): one `history` webhook change. History creates contacts, conversations and messages but NO leads, no bell
// and no owner (Q1): every message is recorded with origin `history`. One transaction per thread (a customer's chat), each
// idempotent on the WhatsApp message id; the number's progress moves in the same transaction and only ever up (chunks
// can arrive out of order). `done` is decided by the watchdog (T9), not by a chunk, because chunks can still arrive after
// the one that says 100.
//
// Nothing here logs or returns a phone number, a name or a message body.

/** Meta's error for "the business chose not to share history in the WhatsApp Business app" (ledger A6). */
export const HISTORY_DECLINED = 2593109;

export type HistoryDeps = {
  record: typeof recordMessageTx;
  heartbeat: () => Promise<void>;
};

export type HistoryResult = {
  projectId: string | null;
  /** Reason codes for the row's `error` column. */
  errors: string[];
  counts: Counts;
  /** Items skipped because they could not be recorded (not the parse skips, which the parser counted). */
  skipped: number;
};

const toInput = (number: RoutedNumber, m: NormalizedMessage): RecordMessageInput => ({
  projectId: number.projectId,
  numberId: number.numberId,
  waMessageId: m.waMessageId,
  direction: m.direction,
  customerPhone: m.customerPhone,
  ts: m.ts,
  type: m.type,
  text: m.text ?? undefined,
  origin: 'history',
  ...(m.media ? { media: m.media } : {}),
});

/** A late chunk starts a sync that never began or was marked missed; every other state stays. */
const startIfIdle = (from: 'none' | 'syncing' | 'done' | 'missed' | 'declined') =>
  from === 'none' || from === 'missed' ? ('syncing' as const) : from;

export async function processHistoryChange(
  number: RoutedNumber,
  parsed: ParsedHistory,
  deps: HistoryDeps,
): Promise<HistoryResult> {
  const result: HistoryResult = { projectId: null, errors: [], counts: {}, skipped: 0 };
  const bump = (key: string, n = 1): void => {
    if (n > 0) result.counts[key] = (result.counts[key] ?? 0) + n;
  };
  // R7: photo rows stored by a history write; queued once its transaction has committed (the sweep covers a lost job).
  let photos: string[] = [];
  const tally = (out: RecordOutcome): void => {
    if (out.mediaMessageId) photos.push(out.mediaMessageId);
    if (out.collision) bump('collision');
    else if (out.inserted) bump('history_messages_new');
    else bump('history_messages_duplicate');
  };
  const { projectId, numberId } = number;
  const queuePhotos = async (): Promise<void> => {
    const ids = photos;
    photos = [];
    for (const id of ids) await queueMediaFetch(projectId, id);
  };

  for (const entry of parsed.entries) {
    // An error entry: the business declined to share history, or something Meta did not explain.
    if (entry.errors.length > 0) {
      for (const code of entry.errors) {
        if (code === HISTORY_DECLINED) {
          await withSystem(projectId, (tx) =>
            setSyncState(tx, projectId, numberId, { to: 'declined' }),
          );
          result.errors.push('history_declined');
          bump('history_declined');
        } else {
          result.errors.push(`history_error:${code}`);
          bump('history_error');
          await reportError({
            source: 'job',
            fingerprint: `wa.history:error:${code}`,
            message: 'Meta reported an error in a history webhook',
            context: { code },
          });
        }
      }
      result.projectId = projectId;
      await deps.heartbeat();
      continue;
    }

    bump('history_chunks');
    for (const thread of entry.threads) {
      try {
        await withSystem(projectId, async (tx) => {
          for (const m of thread.messages) {
            // Which Meta kinds are stored as "other" (names only): shows what the "Unsupported message" rows are.
            if (m.otherKind) bump(`history_other_${m.otherKind}`);
            tally(await deps.record(tx, toInput(number, m), {}));
          }
          await setSyncState(tx, projectId, numberId, {
            to: startIfIdle,
            pct: entry.progress,
            chunk: true,
          });
        });
      } catch (err) {
        // The number or client vanished mid-run: skip the thread. Anything else (the database) aborts the row for a retry.
        if (err instanceof AppError && (err.code === 'NOT_FOUND' || err.code === 'VALIDATION')) {
          result.skipped += thread.messages.length || 1;
          continue;
        }
        throw err;
      }
      await queuePhotos();
      bump('history_threads');
      result.projectId = projectId;
      await deps.heartbeat();
    }
    // A chunk whose threads were all skipped still moves the progress bar and restarts the stall clock.
    if (entry.threads.length === 0) {
      await withSystem(projectId, (tx) =>
        setSyncState(tx, projectId, numberId, {
          to: startIfIdle,
          pct: entry.progress,
          chunk: true,
        }),
      );
      result.projectId = projectId;
    }
  }

  // The media follow-up: a message that names a customer, merged into the placeholder row (type upgrade, caption).
  for (const m of parsed.loose) {
    try {
      await withSystem(projectId, async (tx) => {
        const out = await deps.record(tx, toInput(number, m), {});
        tally(out);
        // Did the media follow-up find its placeholder (same wamid) or arrive as a new message? Counts for the logs.
        bump(out.inserted ? 'history_followup_unmatched' : 'history_followup_merged');
        await setSyncState(tx, projectId, numberId, { to: startIfIdle, chunk: true });
      });
    } catch (err) {
      if (err instanceof AppError && (err.code === 'NOT_FOUND' || err.code === 'VALIDATION')) {
        result.skipped++;
        continue;
      }
      throw err;
    }
    await queuePhotos();
    result.projectId = projectId;
    await deps.heartbeat();
  }

  // A business follow-up with no customer phone. Upgrade the placeholder when it is already stored; never invent a
  // contact for the business's own number, and skip when the placeholder has not arrived yet.
  for (const u of parsed.upgrades) {
    const hit = await withSystem(projectId, async (tx) => {
      const merged = await mergeExistingMessageTx(tx, {
        waMessageId: u.waMessageId,
        origin: 'history',
        type: u.type,
        text: u.text,
        ...(u.media ? { media: u.media } : {}),
      });
      if (merged.merged) {
        await setSyncState(tx, projectId, numberId, { to: startIfIdle, chunk: true });
      }
      return merged;
    });
    if (hit.mediaMessageId) await queueMediaFetch(projectId, hit.mediaMessageId);
    if (!hit.merged) {
      result.skipped++;
      continue;
    }
    bump('history_messages_duplicate');
    result.projectId = projectId;
    await deps.heartbeat();
  }
  return result;
}
