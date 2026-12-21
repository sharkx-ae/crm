import { and, eq, ne } from 'drizzle-orm';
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
import { GraphError, sendTextMessage } from './graph.ts';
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
  to: string;
  text: string;
  token: string | null;
  /** An earlier attempt may have reached Meta: do not send again. */
  unconfirmed: boolean;
};

/** Marks the row failed for good (or until staff press Retry) and writes the audit row. */
async function markFailed(
  projectId: string,
  messageId: string,
  conversationId: string,
  numberId: string,
  failure: WaSendFailure,
): Promise<'failed'> {
  await withSystem(projectId, async (tx) => {
    const done = await tx
      .update(waMessages)
      .set({ status: 'failed', errorCode: failure, statusAt: new Date() })
      .where(and(eq(waMessages.id, messageId), eq(waMessages.status, 'pending')))
      .returning({ id: waMessages.id });
    if (done.length === 0) return;
    await audit(tx, {
      actor: { kind: 'system' },
      projectId,
      entity: 'wa_message',
      entityId: messageId,
      action: 'whatsapp.message_failed',
      meta: { conversationId, reason: failure },
    });
    await emitChange(tx, 'message', projectId, conversationId);
  });
  // A standing problem with the number (limit, quality, payment, disconnected): one alert per number per hour.
  if (isStandingProblem(failure)) {
    await reportError({
      source: 'job',
      fingerprint: `wa.send:${failure}:${numberId}`,
      message: `a WhatsApp send was refused (${failure})`,
      context: { projectId, numberId },
    });
  }
  return 'failed';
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
    return 'not_configured';
  }

  const claimed = await withSystem(projectId, async (tx): Promise<Claimed | 'skip'> => {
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
    if (!row || row.origin !== 'crm' || row.status !== 'pending' || !row.wamid.startsWith('crm:')) {
      return 'skip';
    }
    if (!row.text || !row.phone) return 'skip';
    const unconfirmed = row.errorCode === 'sending';
    if (!unconfirmed) {
      await tx.update(waMessages).set({ errorCode: 'sending' }).where(eq(waMessages.id, messageId));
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
      to: row.phone.replace(/\D/g, ''),
      text: row.text,
      token,
      unconfirmed,
    };
  });
  if (claimed === 'skip') return 'skipped';
  if (claimed.unconfirmed) {
    return markFailed(
      projectId,
      messageId,
      claimed.conversationId,
      claimed.numberId,
      'unconfirmed',
    );
  }
  if (!claimed.token) {
    return markFailed(
      projectId,
      messageId,
      claimed.conversationId,
      claimed.numberId,
      'number_not_connected',
    );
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
      // No answer at all (timeout, network): Meta may have taken the message. Never resend on our own.
      if (err.status === null && !err.notSent) {
        return markFailed(
          projectId,
          messageId,
          claimed.conversationId,
          claimed.numberId,
          'unconfirmed',
        );
      }
      if (isTransient(err) && retryCount < MAX_SEND_RETRIES) {
        // Meta answered with a refusal: it did not take the message, so the next attempt may send.
        await clearMarker(projectId, messageId);
        throw new Error('Meta is not accepting a WhatsApp send right now; the queue will retry');
      }
      return markFailed(
        projectId,
        messageId,
        claimed.conversationId,
        claimed.numberId,
        failureOfGraph(err),
      );
    }
    throw err;
  }

  // Meta accepted it: the wamid replaces the placeholder. If the business app's echo of this message already created a row
  // with this id, that row is removed first so the unique id is free: one message, never two.
  await withSystem(projectId, async (tx) => {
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
