import { randomUUID } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import {
  WA_MAX_FILE_BYTES,
  WA_WINDOW_MS,
  type WaSendResponse,
  waSendMediaRequest,
  waSendRequest,
  waSendResponse,
} from '../../contracts/whatsapp.ts';
import { AppError } from '../../lib/errors/index.ts';
import type { ResolvedSession } from '../../lib/http/route.ts';
import { enqueue as defaultEnqueue } from '../../lib/queue/index.ts';
import { emitChange, withSystem } from '../../lib/tenant/index.ts';
import { audit } from '../audit/index.ts';
import { actorOf } from '../auth/actor.ts';
import { contacts } from '../contacts/schema.ts';
import { assertCan } from '../leads/access.ts';
import { canonicalFileName, sendTypeOf, sniffFile } from './file-type.ts';
import { MAX_PHOTO_BYTES } from './graph.ts';
import { charge, rules } from './inbox/limit.ts';
import { waConversations, waMedia, waMessages, waNumbers } from './schema.ts';
import { isRetryable } from './send-errors.ts';

// R8 S1: a staff member replies to a customer. The route stores a `pending` outbound row and queues `wa.message.send`; the
// worker (send-worker.ts) calls Graph. Rules: staff and the client's own users (`whatsapp.send`, own project only), one message to someone who wrote first, only
// inside the 24 h window, never from a number that is not connected. Nothing here logs the text, the phone or a wamid;
// the audit row holds ids and the type.
//
// Refusals are `CONFLICT` with `details.reason` (`window_closed`, `number_not_connected`, `not_retryable`) so the UI shows a
// translated sentence without a new top-level error code.

type Enqueue = typeof defaultEnqueue;
export type SendDeps = { enqueue?: Enqueue; now?: () => Date };

const refuse = (reason: string): AppError => new AppError('CONFLICT', { details: { reason } });

type Target = {
  conversationId: string;
  lastInboundAt: Date | null;
  health: string;
  healthReason: string | null;
};

function assertMaySend(t: Target, now: Date): void {
  if (
    t.health === 'broken' ||
    t.health === 'not_connected' ||
    t.healthReason === 'disconnected_by_user'
  ) {
    throw refuse('number_not_connected');
  }
  if (!t.lastInboundAt || now.getTime() - t.lastInboundAt.getTime() >= WA_WINDOW_MS) {
    throw refuse('window_closed');
  }
}

/** Queues the job. A queue that is down leaves the row `failed` (retryable) instead of `pending` forever. */
async function queueSend(
  projectId: string,
  messageId: string,
  stamp: number,
  enqueue: Enqueue,
): Promise<void> {
  try {
    await enqueue(
      'wa.message.send',
      { messageId, projectId },
      { singletonKey: `wasend:${messageId}:${stamp}`, singletonSeconds: 120 },
    );
  } catch {
    await withSystem(projectId, async (tx) => {
      await tx
        .update(waMessages)
        .set({ status: 'failed', errorCode: 'unavailable', statusAt: new Date() })
        .where(and(eq(waMessages.id, messageId), eq(waMessages.status, 'pending')));
      const [m] = await tx
        .select({ conversationId: waMessages.conversationId })
        .from(waMessages)
        .where(eq(waMessages.id, messageId))
        .limit(1);
      if (m) await emitChange(tx, 'message', projectId, m.conversationId);
    });
  }
}

export async function sendWhatsAppMessage(
  session: ResolvedSession,
  projectId: string,
  conversationId: string,
  raw: unknown,
  deps: SendDeps = {},
): Promise<WaSendResponse> {
  assertCan(session, 'whatsapp.send', projectId);
  const parsed = waSendRequest.parse(raw);
  // Postgres refuses a NUL byte in text (it would be a 500): drop it, and refuse what is empty afterwards.
  const input = { ...parsed, text: parsed.text.replaceAll('\u0000', '') };
  if (input.text.trim() === '') throw new AppError('VALIDATION', { details: { field: 'text' } });
  await charge(session.userId, rules.waSend, 'wa-send');
  const now = deps.now?.() ?? new Date();
  const actor = actorOf(session);
  const messageId = randomUUID();

  const out = await withSystem(projectId, async (tx) => {
    const [target] = await tx
      .select({
        conversationId: waConversations.id,
        lastInboundAt: waConversations.lastInboundAt,
        health: waNumbers.health,
        healthReason: waNumbers.healthReason,
        phone: contacts.phoneE164,
      })
      .from(waConversations)
      .innerJoin(waNumbers, eq(waNumbers.id, waConversations.numberId))
      .innerJoin(contacts, eq(contacts.id, waConversations.contactId))
      .where(and(eq(waConversations.id, conversationId), eq(waConversations.projectId, projectId)))
      .for('update', { of: waConversations })
      .limit(1);
    if (!target || !target.phone) throw new AppError('NOT_FOUND');

    // A double click or a retried request returns the message already queued.
    const [dup] = await tx
      .select({ id: waMessages.id, status: waMessages.status })
      .from(waMessages)
      .where(
        and(
          eq(waMessages.conversationId, conversationId),
          eq(waMessages.clientRequestId, input.clientRequestId),
        ),
      )
      .limit(1);
    if (dup) return { id: dup.id, status: dup.status ?? 'pending', duplicate: true };

    assertMaySend(target, now);

    await tx.insert(waMessages).values({
      id: messageId,
      projectId,
      conversationId,
      waMessageId: `crm:${messageId}`,
      direction: 'out',
      origin: 'crm',
      type: 'text',
      text: input.text,
      ts: now,
      status: 'pending',
      statusAt: now,
      sentBy: session.userId,
      clientRequestId: input.clientRequestId,
    });
    await tx
      .update(waConversations)
      .set({
        lastMessageAt: sql`greatest(${waConversations.lastMessageAt}, ${now.toISOString()}::timestamptz)`,
        lastOutboundAt: sql`greatest(${waConversations.lastOutboundAt}, ${now.toISOString()}::timestamptz)`,
      })
      .where(eq(waConversations.id, conversationId));
    await audit(tx, {
      actor,
      projectId,
      entity: 'wa_message',
      entityId: messageId,
      action: 'whatsapp.message_sent',
      meta: { conversationId, type: 'text' },
    });
    await emitChange(tx, 'message', projectId, conversationId);
    return { id: messageId, status: 'pending' as const, duplicate: false };
  });

  if (!out.duplicate) {
    await queueSend(projectId, out.id, now.getTime(), deps.enqueue ?? defaultEnqueue);
  }
  return waSendResponse.parse({ messageId: out.id, status: out.status, duplicate: out.duplicate });
}

/**
 * R15 S2/S3: staff send one photo, video or document. The bytes arrive raw (the BFF streams them through). The type is
 * decided from the bytes only (D5); a name or a browser type is never trusted. In one transaction the route stores the
 * `pending` outbound row (the caption is its text) and the `ready` file row, writes one audit row and queues the same
 * `wa.message.send` job a text uses: the worker uploads, then sends. The audit row holds ids and the type, never the
 * file name, the caption or a byte.
 */
export async function sendWhatsAppMedia(
  session: ResolvedSession,
  projectId: string,
  conversationId: string,
  rawQuery: unknown,
  bytes: Buffer,
  deps: SendDeps = {},
): Promise<WaSendResponse> {
  assertCan(session, 'whatsapp.send', projectId);
  const q = waSendMediaRequest.parse(rawQuery);
  const fileError = (reason: 'too_large' | 'type_not_allowed' | 'empty') =>
    new AppError('VALIDATION', { details: { field: 'file', reason } });
  if (bytes.length === 0) throw fileError('empty');
  if (bytes.length > WA_MAX_FILE_BYTES) throw fileError('too_large');
  const sniffed = sniffFile(bytes);
  const type = sniffed ? sendTypeOf(sniffed.mime) : null;
  if (!sniffed || !type) throw fileError('type_not_allowed');
  if (type === 'image' && bytes.length > MAX_PHOTO_BYTES) throw fileError('too_large');
  const caption = (q.caption ?? '').replaceAll('\u0000', '').trim();
  const fileName = canonicalFileName(q.fileName, sniffed.mime);

  await charge(session.userId, rules.waSend, 'wa-send');
  const now = deps.now?.() ?? new Date();
  const actor = actorOf(session);
  const messageId = randomUUID();

  const out = await withSystem(projectId, async (tx) => {
    const [target] = await tx
      .select({
        conversationId: waConversations.id,
        lastInboundAt: waConversations.lastInboundAt,
        health: waNumbers.health,
        healthReason: waNumbers.healthReason,
        phone: contacts.phoneE164,
      })
      .from(waConversations)
      .innerJoin(waNumbers, eq(waNumbers.id, waConversations.numberId))
      .innerJoin(contacts, eq(contacts.id, waConversations.contactId))
      .where(and(eq(waConversations.id, conversationId), eq(waConversations.projectId, projectId)))
      .for('update', { of: waConversations })
      .limit(1);
    if (!target || !target.phone) throw new AppError('NOT_FOUND');

    // A double click or a retried request returns the message already queued.
    const [dup] = await tx
      .select({ id: waMessages.id, status: waMessages.status })
      .from(waMessages)
      .where(
        and(
          eq(waMessages.conversationId, conversationId),
          eq(waMessages.clientRequestId, q.clientRequestId),
        ),
      )
      .limit(1);
    if (dup) return { id: dup.id, status: dup.status ?? 'pending', duplicate: true };

    assertMaySend(target, now);

    await tx.insert(waMessages).values({
      id: messageId,
      projectId,
      conversationId,
      waMessageId: `crm:${messageId}`,
      direction: 'out',
      origin: 'crm',
      type,
      text: caption === '' ? null : caption,
      ts: now,
      status: 'pending',
      statusAt: now,
      sentBy: session.userId,
      clientRequestId: q.clientRequestId,
    });
    // Stored now, so the thread shows the file at once. `crm:` marks "Meta does not have it yet".
    await tx.insert(waMedia).values({
      messageId,
      projectId,
      mediaId: `crm:${messageId}`,
      mime: sniffed.mime,
      bytes,
      size: bytes.length,
      fileName,
      status: 'ready',
    });
    await tx
      .update(waConversations)
      .set({
        lastMessageAt: sql`greatest(${waConversations.lastMessageAt}, ${now.toISOString()}::timestamptz)`,
        lastOutboundAt: sql`greatest(${waConversations.lastOutboundAt}, ${now.toISOString()}::timestamptz)`,
      })
      .where(eq(waConversations.id, conversationId));
    await audit(tx, {
      actor,
      projectId,
      entity: 'wa_message',
      entityId: messageId,
      action: 'whatsapp.message_sent',
      meta: { conversationId, type },
    });
    await emitChange(tx, 'message', projectId, conversationId);
    return { id: messageId, status: 'pending' as const, duplicate: false };
  });

  if (!out.duplicate) {
    await queueSend(projectId, out.id, now.getTime(), deps.enqueue ?? defaultEnqueue);
  }
  return waSendResponse.parse({ messageId: out.id, status: out.status, duplicate: out.duplicate });
}

/** Retry a failed message whose failure can pass. The window and the number are checked again. */
export async function retryWhatsAppMessage(
  session: ResolvedSession,
  projectId: string,
  messageId: string,
  deps: SendDeps = {},
): Promise<WaSendResponse> {
  assertCan(session, 'whatsapp.send', projectId);
  await charge(session.userId, rules.waSend, 'wa-send');
  const now = deps.now?.() ?? new Date();
  const actor = actorOf(session);

  await withSystem(projectId, async (tx) => {
    const [row] = await tx
      .select({
        status: waMessages.status,
        origin: waMessages.origin,
        type: waMessages.type,
        errorCode: waMessages.errorCode,
        conversationId: waConversations.id,
        lastInboundAt: waConversations.lastInboundAt,
        health: waNumbers.health,
        healthReason: waNumbers.healthReason,
      })
      .from(waMessages)
      .innerJoin(waConversations, eq(waConversations.id, waMessages.conversationId))
      .innerJoin(waNumbers, eq(waNumbers.id, waConversations.numberId))
      .where(and(eq(waMessages.id, messageId), eq(waMessages.projectId, projectId)))
      .for('update', { of: waMessages })
      .limit(1);
    if (!row || row.origin !== 'crm') throw new AppError('NOT_FOUND');
    if (row.status !== 'failed' || !isRetryable(row.errorCode)) throw refuse('not_retryable');
    assertMaySend(row, now);
    await tx
      .update(waMessages)
      // The worker only sends rows that still hold the placeholder id; a message Meta already gave an id (then reported
      // failed) goes back to the placeholder so the retry is a fresh send.
      .set({ status: 'pending', errorCode: null, statusAt: now, waMessageId: `crm:${messageId}` })
      .where(eq(waMessages.id, messageId));
    await audit(tx, {
      actor,
      projectId,
      entity: 'wa_message',
      entityId: messageId,
      action: 'whatsapp.message_sent',
      meta: {
        conversationId: row.conversationId,
        type: row.type,
        retry: true,
      },
    });
    await emitChange(tx, 'message', projectId, row.conversationId);
  });

  await queueSend(projectId, messageId, now.getTime(), deps.enqueue ?? defaultEnqueue);
  return waSendResponse.parse({ messageId, status: 'pending', duplicate: false });
}
