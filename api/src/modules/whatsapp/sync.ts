import { and, eq, sql } from 'drizzle-orm';
import { type Keyring, openToken } from '../../lib/crypto/index.ts';
import { getCryptoEnv, getMetaEnv, type MetaEnv } from '../../lib/env.ts';
import { reportError } from '../../lib/errors/index.ts';
import { createLogger } from '../../lib/log/index.ts';
import { enqueue as defaultEnqueue } from '../../lib/queue/index.ts';
import { type Tx, withSystem } from '../../lib/tenant/index.ts';
import { integrations, integrationTokens } from '../integrations/hub/schema.ts';
import { GraphError, requestSmbSync } from './graph.ts';
import { applyHealthTransitions, mapProbeRefusal } from './health.ts';
import { type RoutedNumber, routeById, routeUnsynced } from './route-number.ts';
import { waConversations, waNumbers } from './schema.ts';
import { setSyncState } from './sync-state.ts';

// F3b (plan §6.4, §7.9): asking Meta for the Business app's contacts and chat history, and watching the sync afterwards.
// Meta pushes the data as webhooks after one request per step, within 24 h of onboarding; there is no cursor to resume
// from. "Resume" therefore means: our processing resumes (idempotent rows, the sweep) and the request step resumes (attempt
// markers). The token is decrypted here and in health.ts only, inside the function that makes the Graph call: it is not
// logged, stored, passed to a job, put in an error or an audit row.

const HOUR = 3_600_000;
const WINDOW_MS = 24 * HOUR; // Meta: the sync can be requested within 24 h of onboarding
const STALL_MS = 12 * HOUR; // the request was accepted and NO chunk ever arrived for this long: the sync is stuck
const QUIET_MS = 10 * 60_000; // progress 100 and no chunk for this long: finished
// Chunks arrived but progress never reached 100 (an empty phase sends no webhook, ledger A4): quiet this long is finished.
// A chunk that still arrives later is imported anyway; only the percentage moves.
const PARTIAL_QUIET_MS = HOUR;
const RETRY_GAP_MS = 10 * 60_000; // the watchdog does not re-queue a request more often than this (first hour)
// R9: a number Meta keeps refusing is asked less and less often: every 10 minutes in the first hour after connecting,
// hourly until 6 hours, then every 6 hours. The age of the number is the only state needed (no counter column).
function retryGapMs(ageMs: number): number {
  if (ageMs < HOUR) return RETRY_GAP_MS;
  if (ageMs < 6 * HOUR) return HOUR;
  return 6 * HOUR;
}
// A refusal is e-mailed only in the first minutes after connecting; later ones are only logged (the log line has the codes),
// and a sync that never works ends as `missed` (the banner says "reconnect").
const REPORT_REFUSAL_WITHIN_MS = 20 * 60_000;
// Shorter than pg-boss's 60s retry and longer than two Graph calls (10s each). A second worker that sees an attempt
// this fresh is still inside the request, so it must not send another. A retry after the job has returned is older.
const IN_FLIGHT_MS = 45_000;

const log = createLogger('info', { service: 'worker' });

export type SyncDeps = { meta?: MetaEnv | null; ring?: Keyring | null };

export type SyncOutcome =
  | 'requested' // both steps accepted
  | 'skipped' // nothing to do: already requested, or not in a state that needs it
  | 'missed' // the 24 h window passed before the request
  | 'refused' // Meta answered "no" to the history request: not retried inside the job, the watchdog asks again later
  | 'not_configured' // Meta or the token key is not set on this worker
  | 'no_token' // no stored token for this number's WABA (seed data)
  | 'missing'; // the number no longer exists

type NumberRow = typeof waNumbers.$inferSelect;

/**
 * Sends the contacts request, then the history request, each once. A request that was started but never marked accepted
 * (we crashed between Meta's answer and our write) is sent again. A 4xx on such a repeat means Meta already had it,
 * except a token rejection, a removed permission or HTTP 429: those were not accepted (ledger A8, R7: the "already had
 * it" code is a guess until the first real connect). A 4xx on a first attempt is a real failure.
 * `now` moves the 24 h clock in tests; markers always use the real time.
 */
export async function requestHistorySync(
  numberId: string,
  now: Date = new Date(),
  deps: SyncDeps = {},
): Promise<SyncOutcome> {
  const routed = await routeById(numberId);
  if (!routed) return 'missing';
  const { projectId } = routed;

  const row = await withSystem(projectId, async (tx) => {
    const [n] = await tx.select().from(waNumbers).where(eq(waNumbers.id, numberId)).limit(1);
    return n ?? null;
  });
  if (!row) return 'missing';
  // R4: clearing the sync markers must not start history again for a number the person disconnected.
  if (row.healthReason === 'disconnected_by_user') return 'skipped';
  if ((row.syncState !== 'none' && row.syncState !== 'syncing') || row.syncHistoryAt) {
    return 'skipped';
  }

  // The window is for the request: after it, Meta will not accept one.
  if (now.getTime() >= row.onboardedAt.getTime() + WINDOW_MS) {
    await markMissed(routed);
    return 'missed';
  }

  const meta = deps.meta === undefined ? getMetaEnv() : deps.meta;
  const ring = deps.ring === undefined ? getCryptoEnv() : deps.ring;
  if (!meta || !ring) {
    await reportError({
      source: 'job',
      fingerprint: 'wa.sync:not_configured',
      message:
        'the worker has no Meta settings or token key, so a history sync cannot be requested',
    });
    return 'not_configured';
  }

  const secret = await withSystem(projectId, async (tx) => {
    const [t] = await tx
      .select({
        integrationId: integrations.id,
        encValue: integrationTokens.encValue,
        keyId: integrationTokens.keyId,
      })
      .from(integrations)
      .innerJoin(integrationTokens, eq(integrationTokens.integrationId, integrations.id))
      .where(
        and(
          eq(integrations.projectId, projectId),
          eq(integrations.platform, 'whatsapp'),
          eq(integrationTokens.accountRef, row.wabaId),
        ),
      )
      .limit(1);
    return t ?? null;
  });
  if (!secret) return 'no_token';

  // The plaintext exists only in this scope.
  let token: string;
  try {
    token = openToken(
      ring,
      { encValue: secret.encValue, keyId: secret.keyId },
      `integration_tokens:${projectId}:${secret.integrationId}:${row.wabaId}`,
    );
  } catch {
    throw new Error('the stored WhatsApp token could not be opened');
  }
  const gc = { appId: meta.appId, appSecret: meta.appSecret, graphVersion: meta.graphVersion };

  // One in-flight request per number. The marker commits before the POST, so two jobs (connect and the watchdog use
  // different queue keys) cannot both be inside the call.
  const claim = await claimAttempt(projectId, numberId, new Date());
  if (claim === 'missing') return 'missing';
  if (claim === 'busy') return 'skipped';

  // Step 1: contacts. They only give the address-book names, so a failure here must not stop the history request (the
  // two requests are independent). A dead token or a removed permission is not that case: history would fail the same
  // way, so it still ends the run (code 10 does not: see importRefused). Anything else is reported once by code and not retried: a retry would be read as a
  // repeat of an accepted request and a refusal would be counted as accepted.
  let contactsRefusal: Refusal | null = null;
  if (!row.syncContactsAt) {
    const repeat = row.syncAttemptAt !== null;
    try {
      const out = await step(row, routed, gc, token, 'smb_app_state_sync', repeat, null);
      if (out.refused) contactsRefusal = out.refused;
    } catch (err) {
      if (!(err instanceof GraphError) || hardRefusal(err)) throw err;
      await reportError({
        source: 'job',
        fingerprint: 'wa.sync:contacts_failed',
        message: 'the contacts request failed; the history request goes on',
        context: { kind: err.kind, graphCode: err.code },
      });
    }
  }
  // Step 2: history. A repeat is only an attempt that, before this call claimed the row, started after contacts were
  // accepted. The claim itself writes a fresh attempt, so it must not be read back as that signal.
  const fresh = await withSystem(projectId, async (tx) => {
    const [n] = await tx.select().from(waNumbers).where(eq(waNumbers.id, numberId)).limit(1);
    return n ?? null;
  });
  if (!fresh) return 'missing';
  const repeatHistory =
    row.syncContactsAt !== null &&
    row.syncAttemptAt !== null &&
    row.syncAttemptAt.getTime() > row.syncContactsAt.getTime();
  const history = await step(
    fresh,
    routed,
    gc,
    token,
    'history',
    repeatHistory,
    fresh.syncContactsAt,
  );
  if (history.refused) {
    // Meta said no. Not thrown: pg-boss would retry it three more times and e-mail an alert for every round. The
    // watchdog asks again, less and less often (see retryGapMs). Only the first minutes after connecting are e-mailed.
    if (now.getTime() - row.onboardedAt.getTime() < REPORT_REFUSAL_WITHIN_MS) {
      await reportError({
        source: 'job',
        fingerprint: 'wa.sync:history_refused',
        message:
          'Meta refused the history request; it is retried less and less often, and the number ends as missed if it never works',
        context: {
          graphCode: history.refused.code,
          graphSubcode: history.refused.subcode,
          contactsGraphCode: contactsRefusal?.code ?? null,
        },
      });
    }
    return 'refused';
  }
  if (contactsRefusal) {
    await reportError({
      source: 'job',
      fingerprint: 'wa.sync:contacts_failed',
      message: 'the contacts request failed; the history request went on',
      context: { kind: 'rejected', graphCode: contactsRefusal.code },
    });
  }
  return 'requested';
}

type Refusal = { code: number | null; subcode: number | null };

async function step(
  row: NumberRow,
  routed: RoutedNumber,
  gc: { appId: string; appSecret: string; graphVersion: string },
  token: string,
  syncType: 'smb_app_state_sync' | 'history',
  repeat: boolean,
  /** The attempt marker to go back to when Meta definitely refuses a first attempt. */
  beforeAttempt: Date | null,
): Promise<{ refused: Refusal | null }> {
  const { projectId, numberId } = routed;
  const attemptAt = new Date();
  // Record that the request is about to go out, and commit it before the network call.
  await withSystem(projectId, (tx) => setSyncState(tx, projectId, numberId, { attemptAt }));
  let requestId: string | null = null;
  try {
    requestId = (await requestSmbSync(gc, token, row.phoneNumberId, syncType)).requestId;
  } catch (err) {
    if (err instanceof GraphError && err.kind === 'rejected' && repeat && !hardRefusal(err)) {
      // Meta refused a request we may already have made: treat it as accepted (R7). A token, permission or rate-limit
      // refusal is not that case: nothing was accepted.
      log.warn('wa sync repeat refused, treated as accepted', {
        numberId,
        syncType,
        graphCode: err.code,
        graphSubcode: err.subcode,
        fbtraceId: err.fbtraceId,
      });
    } else if (
      syncType === 'history' &&
      err instanceof GraphError &&
      err.kind === 'rejected' &&
      !hardRefusal(err) &&
      (await hasChats(projectId, numberId))
    ) {
      // A reconnect of a number we already hold chats for: Meta may not take a second history request (ledger A8, not
      // documented). The chats we have stay, so this is "done", not a failure to retry or alert. A first connect has no
      // chats and still fails below.
      await clearAttemptIfOurs(projectId, numberId, attemptAt, beforeAttempt);
      await withSystem(projectId, (tx) => setSyncState(tx, projectId, numberId, { to: 'done' }));
      log.warn('wa history request refused on a reconnect, kept the chats we have', {
        numberId,
        graphCode: err.code,
        graphSubcode: err.subcode,
        fbtraceId: err.fbtraceId,
      });
      return { refused: null };
    } else {
      if (err instanceof GraphError && err.kind === 'rejected' && (!repeat || hardRefusal(err))) {
        // Meta answered, so nothing was requested. Clear the marker only if it is still the one this call wrote:
        // another worker may have started its own request. A timeout or a crash keeps the marker.
        await clearAttemptIfOurs(projectId, numberId, attemptAt, beforeAttempt);
        // Code 10 here is about the import only (see importRefused): the health probe decides if the number is broken.
        const target = mapProbeRefusal(err.code, err.subcode);
        if (target.kind === 'set' && !importRefused(err))
          await applyHealthTransitions(projectId, [numberId], target);
      }
      if (err instanceof GraphError) {
        log.warn('wa sync request failed', {
          numberId,
          syncType,
          kind: err.kind,
          graphCode: err.code,
          graphSubcode: err.subcode,
          fbtraceId: err.fbtraceId,
        });
      }
      // R9: a plain refusal (4xx that is not a token, permission or rate-limit answer) is returned, not thrown: retrying it
      // inside the job only repeats the same answer. A timeout or a 5xx is still thrown and retried by pg-boss.
      if (
        err instanceof GraphError &&
        err.kind === 'rejected' &&
        (!hardRefusal(err) || importRefused(err))
      ) {
        return { refused: { code: err.code, subcode: err.subcode } };
      }
      throw err; // pg-boss retries (3 times, backoff); the last failure is reported by runJob
    }
  }
  const accepted = new Date();
  await withSystem(projectId, (tx) =>
    setSyncState(
      tx,
      projectId,
      numberId,
      syncType === 'history'
        ? { historyAcceptedAt: accepted, to: 'syncing' }
        : { contactsAcceptedAt: accepted },
    ),
  );
  log.info('wa sync request accepted', { numberId, syncType, requestId });
  return { refused: null };
}

/** True when this number already has at least one chat stored (it was connected and synced before). */
async function hasChats(projectId: string, numberId: string): Promise<boolean> {
  return withSystem(projectId, async (tx) => {
    const [c] = await tx
      .select({ id: waConversations.id })
      .from(waConversations)
      .where(eq(waConversations.numberId, numberId))
      .limit(1);
    return c !== undefined;
  });
}

/** A refusal Meta did not accept: a dead token, a removed permission, or HTTP 429. An unknown 4xx is not one of these. */
function hardRefusal(err: GraphError): boolean {
  return err.status === 429 || mapProbeRefusal(err.code, err.subcode).kind === 'set';
}

/**
 * Code 10 on `smb_app_data`: a missing permission OR an account that is not eligible for this endpoint (Meta's error-code page).
 * Seen in production (2026-12-24) on a number whose token held both permissions and whose messages arrived. So it is a refusal
 * of the import, never "already accepted" and never "done", and it says nothing about the connection itself.
 */
function importRefused(err: GraphError): boolean {
  return err.code === 10 && err.status !== 429;
}

/**
 * Takes the in-flight marker when no request is already inside its Graph calls. The update commits before the POST.
 * `busy` means another worker wrote the marker within {@link IN_FLIGHT_MS}.
 */
async function claimAttempt(
  projectId: string,
  numberId: string,
  now: Date,
): Promise<'ok' | 'busy' | 'missing'> {
  return withSystem(projectId, async (tx) => {
    const [row] = await tx
      .select({ attempt: waNumbers.syncAttemptAt })
      .from(waNumbers)
      .where(eq(waNumbers.id, numberId))
      .for('no key update');
    if (!row) return 'missing';
    if (row.attempt && now.getTime() - row.attempt.getTime() < IN_FLIGHT_MS) return 'busy';
    await tx.update(waNumbers).set({ syncAttemptAt: now }).where(eq(waNumbers.id, numberId));
    return 'ok';
  });
}

/** Puts the marker back only when it is still the timestamp this call wrote. */
async function clearAttemptIfOurs(
  projectId: string,
  numberId: string,
  ours: Date,
  restore: Date | null,
): Promise<void> {
  await withSystem(projectId, async (tx) => {
    const [row] = await tx
      .select({ attempt: waNumbers.syncAttemptAt })
      .from(waNumbers)
      .where(eq(waNumbers.id, numberId))
      .for('no key update');
    if (!row?.attempt || row.attempt.getTime() !== ours.getTime()) return;
    await setSyncState(tx, projectId, numberId, { attemptAt: restore });
  });
}

async function markMissed(n: RoutedNumber): Promise<void> {
  await withSystem(n.projectId, (tx) =>
    setSyncState(tx, n.projectId, n.numberId, { to: 'missed' }),
  );
}

// ---- the watchdog -------------------------------------------------------------------------------------------------------

export type WatchResult = { enqueued: number; missed: number; done: number };

/** True while a history webhook for this number is stored but not processed yet (more data is still coming). */
async function historyPending(tx: Tx, phoneNumberId: string, since: Date): Promise<boolean> {
  const probe = JSON.stringify({
    entry: [
      { changes: [{ field: 'history', value: { metadata: { phone_number_id: phoneNumberId } } }] },
    ],
  });
  const res = await tx.execute<{ n: string }>(sql`
    SELECT count(*)::text AS n FROM webhook_events
    WHERE provider = 'meta' AND processed_at IS NULL AND received_at >= ${since.toISOString()}::timestamptz
      AND payload @> ${probe}::jsonb`);
  return Number(res.rows[0]?.n ?? 0) > 0;
}

/**
 * Runs with `meta.sweep`. Per number that is `none` or `syncing`, and only for numbers that have a stored token (seed
 * numbers have none): starts a sync that never started, marks `missed` a sync that never began or went quiet for 12 hours,
 * and marks `done` a sync at 100 % that has been quiet for 10 minutes with no history row left to process. A chunk that
 * arrives after `missed` is still processed; the state then follows the evidence (see history.ts).
 */
export async function watchSyncs(
  now: Date = new Date(),
  enqueue: typeof defaultEnqueue = defaultEnqueue,
): Promise<WatchResult> {
  const out: WatchResult = { enqueued: 0, missed: 0, done: 0 };
  const toQueue: RoutedNumber[] = [];

  for (const n of await routeUnsynced()) {
    const { projectId, numberId } = n;
    const action = await withSystem(projectId, async (tx) => {
      // Lock first, then decide. A chunk that commits between an unlocked read and this write used to be marked
      // missed on the stale decision; the locked row is the one the decision applies to.
      const [row] = await tx
        .select()
        .from(waNumbers)
        .where(eq(waNumbers.id, numberId))
        .for('no key update')
        .limit(1);
      if (!row) return null;
      // R4: a disconnected number stays quiet even when a sibling keeps the WABA token.
      if (row.healthReason === 'disconnected_by_user') return null;
      const [token] = await tx
        .select({ id: integrationTokens.id })
        .from(integrationTokens)
        .innerJoin(integrations, eq(integrations.id, integrationTokens.integrationId))
        .where(
          and(eq(integrations.projectId, projectId), eq(integrationTokens.accountRef, row.wabaId)),
        )
        .limit(1);
      if (!token) return null; // no token: seed data, nothing to sync

      const t = now.getTime();
      const inWindow = t < row.onboardedAt.getTime() + WINDOW_MS;
      if (row.syncState === 'none' && !row.syncHistoryAt) {
        if (!inWindow) {
          await setSyncState(tx, projectId, numberId, { to: 'missed' });
          return 'missed' as const;
        }
        const recentAttempt = row.syncAttemptAt && t - row.syncAttemptAt.getTime() < RETRY_GAP_MS;
        return recentAttempt ? null : ('enqueue' as const);
      }
      if (row.syncState === 'syncing') {
        const chunkAt = row.syncLastChunkAt;
        // No chunk ever arrived: Meta accepted the request and sent nothing for 12 h.
        if (!chunkAt && row.syncHistoryAt && t - row.syncHistoryAt.getTime() > STALL_MS) {
          await setSyncState(tx, projectId, numberId, { to: 'missed' });
          return 'missed' as const;
        }
        // Data arrived and then went quiet: 100 % after 10 minutes, a partial run after an hour.
        const quietFor = row.syncPct >= 100 ? QUIET_MS : PARTIAL_QUIET_MS;
        if (
          chunkAt &&
          t - chunkAt.getTime() > quietFor &&
          !(await historyPending(tx, row.phoneNumberId, row.onboardedAt))
        ) {
          await setSyncState(tx, projectId, numberId, { to: 'done' });
          return 'done' as const;
        }
      }
      return null;
    });
    if (action === 'missed') out.missed++;
    else if (action === 'done') out.done++;
    else if (action === 'enqueue') toQueue.push(n);
  }

  // After the transactions (the rule for every enqueue). A key per 10-minute bucket keeps one request per bucket.
  for (const n of toQueue) {
    const gap = retryGapMs(now.getTime() - n.onboardedAt.getTime());
    const bucket = Math.floor(now.getTime() / gap);
    try {
      await enqueue(
        'wa.history.sync',
        { numberId: n.numberId },
        { singletonKey: `${n.numberId}:${bucket}`, singletonSeconds: gap / 1000 },
      );
      out.enqueued++;
    } catch {
      // the next run (5 minutes later) tries again
    }
  }
  return out;
}
