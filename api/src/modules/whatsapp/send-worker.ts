import { and, asc, eq, lt, ne } from 'drizzle-orm';
import type { WaSendFailure } from '../../contracts/whatsapp.ts';
import type { Keyring } from '../../lib/crypto/index.ts';
import { getCryptoEnv, getMetaEnv, type MetaEnv } from '../../lib/env.ts';
import { reportError } from '../../lib/errors/index.ts';
import { MAX_SEND_RETRIES } from '../../lib/queue/policy.ts';
import { emitChange, withSystem } from '../../lib/tenant/index.ts';
import { audit } from '../audit/index.ts';
import { contacts } from '../contacts/schema.ts';
import { getToken } from '../integrations/connect/store.ts';
import { integrations } from '../integrations/hub/schema.ts';
import { projects } from '../projects/schema.ts';
import { GraphError, sendTextMessage } from './graph.ts';
import { lockContact } from './record-message.ts';
import { waConversations, waMessages, waNumbers } from './schema.ts';
import { failureOfGraph, isStandingProblem, isTransient } from './send-errors.ts';
import { applyOrphansTx, lockWamid } from './status.ts';

// R8 S1: `wa.message.send` delivers one queued staff reply. The token is opened here for the one call that needs it. The
// outcome is one code: no text, phone, wamid or token in a log, an alert or an error. Idempotent on the row: only a
// `pending` row with the placeholder id is sent, and the wamid Meta returns replaces the placeholder at once.
//
// Never a double send: the claim writes the marker `error_code = 'sending'` before the call. A later attempt that finds the
// marker knows an earlier one may have reached Meta (a crash, a timeout), so it does not send again: the row becomes
// `failed / unconfirmed` and staff decide with Retry. The marker is cleared only when Meta answered with a refusal.

export type SendOutcome = 'sent' | 'skipped' | 'failed' | 'not_configured';
export type SendDeps = { meta?: MetaEnv | null; ring?: Keyring | null };
export type SendJob = { messageId: string; projectId: string };

type Claimed = {
  conversationId: string;
  numberId: string;
  phoneNumberId: string;
  /** The contact's E.164 (for the contact lock `record-message` takes). */
  phone: string;
  to: string;
  text: string;
  token: string | null;
  /** An earlier attempt may have reached Meta: do not send again. */
  unconfirmed: boolean;
};

/**
 * Marks a still-`pending` row failed (until staff press Retry) and writes the audit row. `failure` may be a function of the
 * row's marker, read under the same row lock: a row that holds `sending` may have reached Meta and must say `unconfirmed`.
 * Returns whether this call closed the row.
 */
async function closePending(
  projectId: string,
  messageId: string,
  failure: WaSendFailure | ((marker: string | null) => WaSendFailure),
): Promise<WaSendFailure | null> {
  return withSystem(projectId, async (tx) => {
    const [row] = await tx
      .select({ conversationId: waMessages.conversationId, errorCode: waMessages.errorCode })
      .from(waMessages)
      .where(
        and(
          eq(waMessages.id, messageId),
          eq(waMessages.origin, 'crm'),
          eq(waMessages.status, 'pending'),
        ),
      )
      .for('update')
      .limit(1);
    if (!row) return null;
    const reason = typeof failure === 'function' ? failure(row.errorCode) : failure;
    await tx
      .update(waMessages)
      .set({ status: 'failed', errorCode: reason, statusAt: new Date() })
      .where(eq(waMessages.id, messageId));
    await audit(tx, {
      actor: { kind: 'system' },
      projectId,
      entity: 'wa_message',
      entityId: messageId,
      action: 'whatsapp.message_failed',
      meta: { conversationId: row.conversationId, reason },
    });
    await emitChange(tx, 'message', projectId, row.conversationId);
    return reason;
  });
}

/** The job cannot finish this row (no settings, its last attempt broke, or it was lost): never leave it `pending`. */
const stuckReason = (marker: string | null): WaSendFailure =>
  marker === 'sending' ? 'unconfirmed' : 'unavailable';

/** Closes a `pending` row its job gave up on. Safe to call on a row that is no longer pending (does nothing). */
export async function closeStuckSend(projectId: string, messageId: string): Promise<boolean> {
  return (await closePending(projectId, messageId, stuckReason)) !== null;
}

/** Marks the row failed for good (or until staff press Retry) and writes the audit row. */
async function markFailed(
  projectId: string,
  messageId: string,
  numberId: string,
  failure: WaSendFailure,
): Promise<'failed'> {
  const closed = await closePending(projectId, messageId, failure);
  // A standing problem with the number (limit, quality, payment, disconnected): one alert per number per hour.
  if (closed && isStandingProblem(failure)) {
    await reportError({
      source: 'job',
      fingerprint: `wa.send:${failure}:${numberId}`,
      message: `a WhatsApp send was refused (${failure})`,
      context: { projectId, numberId },
    });
  }
  return 'failed';
}

/** True when Meta may have accepted the message even though the call did not return a usable id. */
export function mayHaveSent(err: GraphError): boolean {
  if (err.notSent) return false;
  return err.status === null || (err.status >= 200 && err.status < 400);
}

async function clearMarker(projectId: string, messageId: string): Promise<void> {
  await withSystem(projectId, (tx) =>
    tx
      .update(waMessages)
      .set({ errorCode: null })
      .where(and(eq(waMessages.id, messageId), eq(waMessages.errorCode, 'sending'))),
  );
}

export async function deliverMessage(
  job: SendJob,
  retryCount: number,
  deps: SendDeps = {},
): Promise<SendOutcome> {
  const { projectId, messageId } = job;
  const meta = deps.meta === undefined ? getMetaEnv() : deps.meta;
  const ring = deps.ring === undefined ? getCryptoEnv() : deps.ring;
  if (!meta || !ring) {
    await reportError({
      source: 'job',
      fingerprint: 'wa.send:not_configured',
      message: 'the worker has no Meta settings or token key, so WhatsApp messages cannot be sent',
    });
    // Nothing was sent: the row shows "not sent" with Retry instead of a clock forever.
    await closePending(projectId, messageId, 'unavailable');
    return 'not_configured';
  }

  const claimed = await withSystem(
    projectId,
    async (tx): Promise<Claimed | 'skip' | 'no_phone'> => {
      const [row] = await tx
        .select({
          status: waMessages.status,
          origin: waMessages.origin,
          wamid: waMessages.waMessageId,
          text: waMessages.text,
          errorCode: waMessages.errorCode,
          conversationId: waConversations.id,
          numberId: waNumbers.id,
          phoneNumberId: waNumbers.phoneNumberId,
          wabaId: waNumbers.wabaId,
          phone: contacts.phoneE164,
        })
        .from(waMessages)
        .innerJoin(waConversations, eq(waConversations.id, waMessages.conversationId))
        .innerJoin(waNumbers, eq(waNumbers.id, waConversations.numberId))
        .innerJoin(contacts, eq(contacts.id, waConversations.contactId))
        .where(and(eq(waMessages.id, messageId), eq(waMessages.projectId, projectId)))
        .for('update', { of: waMessages })
        .limit(1);
      // Already sent (wamid replaced), failed, or not a staff reply: nothing to do. A retried job never sends twice.
      if (
        !row ||
        row.origin !== 'crm' ||
        row.status !== 'pending' ||
        !row.wamid.startsWith('crm:')
      ) {
        return 'skip';
      }
      // Cannot happen for a row the route stored (text required, contact with a phone); closed rather than left pending.
      if (!row.text || !row.phone) return 'no_phone';
      const unconfirmed = row.errorCode === 'sending';
      if (!unconfirmed) {
        await tx
          .update(waMessages)
          .set({ errorCode: 'sending' })
          .where(eq(waMessages.id, messageId));
      }
      const [integration] = await tx
        .select({ id: integrations.id })
        .from(integrations)
        .where(and(eq(integrations.projectId, projectId), eq(integrations.platform, 'whatsapp')))
        .limit(1);
      let token: string | null = null;
      if (integration) {
        try {
          token =
            (
              await getToken(tx, ring, {
                projectId,
                integrationId: integration.id,
                accountRef: row.wabaId,
              })
            )?.value ?? null;
        } catch {
          token = null;
        }
      }
      return {
        conversationId: row.conversationId,
        numberId: row.numberId,
        phoneNumberId: row.phoneNumberId,
        phone: row.phone,
        to: row.phone.replace(/\D/g, ''),
        text: row.text,
        token,
        unconfirmed,
      };
    },
  );
  if (claimed === 'skip') return 'skipped';
  if (claimed === 'no_phone') {
    await closePending(projectId, messageId, 'unknown');
    return 'failed';
  }
  if (claimed.unconfirmed) {
    return markFailed(projectId, messageId, claimed.numberId, 'unconfirmed');
  }
  if (!claimed.token) {
    return markFailed(projectId, messageId, claimed.numberId, 'number_not_connected');
  }

  const gc = { appId: meta.appId, appSecret: meta.appSecret, graphVersion: meta.graphVersion };
  let wamid: string;
  try {
    ({ wamid } = await sendTextMessage(
      gc,
      claimed.token,
      claimed.phoneNumberId,
      claimed.to,
      claimed.text,
    ));
  } catch (err) {
    if (err instanceof GraphError) {
      // Meta may have taken the message: no answer at all (timeout, network), or a success status whose body we could not
      // read (bad shape, too large). Never resend on our own: staff check the phone and decide with Retry.
      if (mayHaveSent(err)) {
        return markFailed(projectId, messageId, claimed.numberId, 'unconfirmed');
      }
      if (isTransient(err) && retryCount < MAX_SEND_RETRIES) {
        // Meta answered with a refusal (4xx/5xx), or the request never left: it did not take the message, so the next
        // attempt may send.
        await clearMarker(projectId, messageId);
        throw new Error('Meta is not accepting a WhatsApp send right now; the queue will retry');
      }
      return markFailed(projectId, messageId, claimed.numberId, failureOfGraph(err));
    }
    throw err;
  }

  // Meta accepted it: the wamid replaces the placeholder. If the business app's echo of this message already created a row
  // with this id, that row is removed first so the unique id is free: one message, never two.
  await withSystem(projectId, async (tx) => {
    // The contact lock `record-message` holds while it stores an echo: an echo insert still in flight finishes first (and
    // is removed below), or waits and then merges into this row. Without it the update could hit the unique id.
    await lockContact(tx, projectId, claimed.phone);
    // The same lock a delivery receipt takes: a receipt either lands before this (kept, applied below) or after it (matches).
    await lockWamid(tx, wamid);
    await tx
      .delete(waMessages)
      .where(and(eq(waMessages.waMessageId, wamid), ne(waMessages.id, messageId)));
    await tx
      .update(waMessages)
      .set({ waMessageId: wamid, status: 'sent', statusAt: new Date(), errorCode: null })
      .where(and(eq(waMessages.id, messageId), eq(waMessages.status, 'pending')));
    await applyOrphansTx(tx, projectId, wamid);
    await emitChange(tx, 'message', projectId, claimed.conversationId);
  });
  return 'sent';
}

// ---- Sweep (meta.sweep, every 5 minutes) --------------------------------------------------------------------------------

/**
 * A `pending` row older than this has no live job: every attempt is bounded (Graph 10 s, job expiry 120 s, four attempts
 * with 15/30/60 s backoff, under 10 minutes in all). Its job was lost (the api died before the enqueue, the worker died, the
 * job expired on its last attempt).
 */
export const STUCK_SEND_AFTER_MS = 15 * 60_000;
const SWEEP_BATCH = 50;

/**
 * Closes staff replies whose job was lost, so none shows a clock forever: `unconfirmed` when an attempt may have reached
 * Meta (the `sending` marker), else `unavailable`. Both show Retry. Never sends anything itself.
 */
export async function sweepStuckSends(o: { now?: Date } = {}): Promise<{ closed: number }> {
  const before = new Date((o.now ?? new Date()).getTime() - STUCK_SEND_AFTER_MS);
  const ids = await withSystem(null, (tx) => tx.select({ id: projects.id }).from(projects));
  let closed = 0;
  for (const { id: projectId } of ids) {
    const rows = await withSystem(projectId, (tx) =>
      tx
        .select({ id: waMessages.id })
        .from(waMessages)
        .where(
          and(
            eq(waMessages.origin, 'crm'),
            eq(waMessages.status, 'pending'),
            lt(waMessages.statusAt, before),
          ),
        )
        .orderBy(asc(waMessages.statusAt))
        .limit(SWEEP_BATCH),
    );
    for (const r of rows) {
      if (await closeStuckSend(projectId, r.id)) closed += 1;
    }
  }
  return { closed };
}
