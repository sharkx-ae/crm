import { and, desc, eq, ne, sql } from 'drizzle-orm';
import {
  type RecordMessageInput,
  type RecordMessageResult,
  recordMessageInput,
} from '../../contracts/functions.ts';
import { AppError, reportError } from '../../lib/errors/index.ts';
import { emitChange, type Tx, withSystem } from '../../lib/tenant/index.ts';
import { onLiveMessage } from '../automation/index.ts';
import { findOrCreateContact } from '../contacts/index.ts';
import { ingestLeadTx, normalisePhone } from '../leads/index.ts';
import { leads } from '../leads/schema.ts';
import { projects } from '../projects/schema.ts';
import { queueMediaFetch } from './media.ts';
import { waConversations, waMedia, waMessages, waNumbers, waPendingNames } from './schema.ts';

/**
 * The per-contact advisory lock every writer of a contact's messages takes (this file, and the R8 send job before it stores
 * Meta's id, so an echo and the stored id never race on the unique message id). `e164` is the normalised phone.
 */
export const lockContact = (tx: Tx, projectId: string, e164: string) =>
  tx.execute(
    sql`select pg_advisory_xact_lock(hashtextextended(${`contact:${projectId}:${e164}`}, 0))`,
  );

// recordMessage (CONTRACTS §4, F3b plan §5.5): one WhatsApp message becomes a message row, its conversation, its contact
// and, for a live customer message with no open lead, a lead: all in the caller's transaction. Idempotent on the
// WhatsApp message id: the same message arriving again (history, echo, live, in any order) merges into one row.
//
// `origin` is the mode (plan D5): `customer` = live inbound, `app` = sent from the Business app (an echo, outbound),
// `history` = backfill (no lead, no bell). Nothing here logs: not a phone number, a name or a message body.

export type RecordExtra = { contactName?: string | null };

export type RecordOutcome = {
  result: RecordMessageResult;
  /** Call AFTER the transaction commits: the new-lead notifications. Never throws a stored message away. */
  afterCommit: () => Promise<void>;
  /** The message row was inserted by this call (not a duplicate, not a collision). */
  inserted: boolean;
  /** A message with this WhatsApp id exists in another client: skipped (plan §5.6). */
  collision: boolean;
  /** The conversation row was created by this call. */
  conversationCreated: boolean;
  /**
   * R7: set when this call stored a `pending` photo row for the message. Call `queueMediaFetch` with it AFTER the commit;
   * a lost job is picked up by the sweep.
   */
  mediaMessageId: string | null;
};

const nothing = async () => {};
/** The id reported for a skipped collision: no message row of this client exists (check `collision` on the outcome). */
const NO_MESSAGE = '00000000-0000-0000-0000-000000000000';

/** The contact's open lead: the rule ingestLeadTx uses (not "not qualified", never a test lead), newest first. */
async function findOpenLead(tx: Tx, projectId: string, contactId: string): Promise<string | null> {
  const [open] = await tx
    .select({ id: leads.id })
    .from(leads)
    .where(
      and(
        eq(leads.projectId, projectId),
        eq(leads.contactId, contactId),
        ne(leads.status, 'not_qualified'),
        eq(leads.isTest, false),
      ),
    )
    .orderBy(desc(leads.createdAt))
    .limit(1);
  return open?.id ?? null;
}

type MessageRow = typeof waMessages.$inferSelect;

/**
 * The same WhatsApp id again (plan §5.5 merge rules). Direction, time and conversation: first writer wins. Origin: live
 * evidence (`customer`, `app`) beats `history`. Type: `other` is upgraded to a real type (history media placeholder, then
 * the media message). Text: only filled when empty. Photo (R7): a photo row is added once, whichever of the placeholder
 * and the follow-up arrives first, and a message that already has one keeps it.
 */
type MergeInput = {
  origin: RecordMessageInput['origin'];
  type: RecordMessageInput['type'];
  text?: string | null;
  media?: RecordMessageInput['media'];
};

/** A `pending` photo row for the message, once. Returns the message id when this call created it. */
async function ensurePhoto(
  tx: Tx,
  projectId: string,
  messageId: string,
  type: RecordMessageInput['type'],
  media: RecordMessageInput['media'],
): Promise<string | null> {
  if (
    !media ||
    !(type === 'image' || type === 'video' || type === 'audio' || type === 'document')
  ) {
    return null;
  }
  const [row] = await tx
    .insert(waMedia)
    .values({
      projectId,
      messageId,
      mediaId: media.id,
      mime: media.mime ?? null,
      fileName: media.fileName ?? null,
    })
    .onConflictDoNothing({ target: waMedia.messageId })
    .returning({ id: waMedia.messageId });
  return row?.id ?? null;
}

/** Returns the message id when this merge stored a new photo row (the caller queues the download after the commit). */
async function merge(tx: Tx, existing: MessageRow, input: MergeInput): Promise<string | null> {
  const patch: Partial<typeof waMessages.$inferInsert> = {};
  if (existing.origin === 'history' && input.origin !== 'history') patch.origin = input.origin;
  if (existing.type === 'other' && input.type !== 'other') patch.type = input.type;
  if (!existing.text && input.text) patch.text = input.text;
  if (Object.keys(patch).length > 0) {
    await tx.update(waMessages).set(patch).where(eq(waMessages.id, existing.id));
  }
  return ensurePhoto(tx, existing.projectId, existing.id, patch.type ?? existing.type, input.media);
}

/**
 * A media follow-up that names no customer (the business number in `from`, no `to`). Upgrades the row that already
 * holds this WhatsApp id. Does nothing when that row is not here yet, and never creates a contact.
 */
export async function mergeExistingMessageTx(
  tx: Tx,
  input: { waMessageId: string } & MergeInput,
): Promise<{ merged: boolean; mediaMessageId: string | null }> {
  const [existing] = await tx
    .select()
    .from(waMessages)
    .where(eq(waMessages.waMessageId, input.waMessageId))
    .limit(1);
  if (!existing) return { merged: false, mediaMessageId: null };
  return { merged: true, mediaMessageId: await merge(tx, existing, input) };
}

/** A Business-app name stored before this phone had a contact; deleted once consumed. */
async function rememberedName(
  tx: Tx,
  projectId: string,
  phone: string,
): Promise<string | undefined> {
  const [row] = await tx
    .delete(waPendingNames)
    .where(and(eq(waPendingNames.projectId, projectId), eq(waPendingNames.phoneE164, phone)))
    .returning({ name: waPendingNames.name });
  const name = row?.name.trim();
  return name ? name : undefined;
}

/** Runs inside the caller's `withSystem(projectId)` transaction. */
export async function recordMessageTx(
  tx: Tx,
  raw: RecordMessageInput,
  extra: RecordExtra = {},
): Promise<RecordOutcome> {
  const input = recordMessageInput.parse(raw);
  const { projectId } = input;
  const done = (
    result: RecordMessageResult,
    flags: Partial<Omit<RecordOutcome, 'result'>> = {},
  ): RecordOutcome => ({
    result,
    afterCommit: nothing,
    inserted: false,
    collision: false,
    conversationCreated: false,
    mediaMessageId: null,
    ...flags,
  });

  // 1. Verify the project exists (no coarse `projects FOR UPDATE`; contact-key advisory lock below serializes per contact).
  const [project] = await tx
    .select({ id: projects.id })
    .from(projects)
    .where(eq(projects.id, projectId));
  if (!project) throw new AppError('NOT_FOUND');

  // 2. The number must be this client's (row-level security also hides another client's).
  const [number] = await tx
    .select({ id: waNumbers.id })
    .from(waNumbers)
    .where(and(eq(waNumbers.id, input.numberId), eq(waNumbers.projectId, projectId)))
    .limit(1);
  if (!number) throw new AppError('NOT_FOUND');

  // 3. The contract says E.164; a number libphonenumber rejects never reaches a contact.
  const phone = normalisePhone(input.customerPhone, null);
  if (!phone?.valid || phone.e164 !== input.customerPhone) {
    throw new AppError('VALIDATION', { details: { field: 'customerPhone' } });
  }

  // Contact-scoped advisory lock: serializes concurrent messages/ingests/state-sync for this phone without blocking other contacts.
  await lockContact(tx, projectId, phone.e164);

  // 4. Duplicate fast path: merge, never create a lead, a bell or a feed row.
  const [existing] = await tx
    .select()
    .from(waMessages)
    .where(eq(waMessages.waMessageId, input.waMessageId))
    .limit(1);
  if (existing) {
    const mediaMessageId = await merge(tx, existing, input);
    const [conversation] = await tx
      .select({ contactId: waConversations.contactId })
      .from(waConversations)
      .where(eq(waConversations.id, existing.conversationId))
      .limit(1);
    const leadId =
      input.origin === 'history' || !conversation
        ? null
        : await findOpenLead(tx, projectId, conversation.contactId);
    return done({ messageId: existing.id, duplicate: true, leadId }, { mediaMessageId });
  }

  // 5. Contact. A customer's WhatsApp profile name fills a missing name, never overwrites one.
  // A name the address book sent before this contact existed fills the same gap.
  const profileName =
    input.origin === 'customer' && extra.contactName?.trim() ? extra.contactName.trim() : undefined;
  const name = profileName ?? (await rememberedName(tx, projectId, input.customerPhone));
  const contact = await findOrCreateContact(tx, projectId, {
    e164: input.customerPhone,
    name,
  });
  const openLeadId =
    input.origin === 'history' || contact.created
      ? null
      : await findOpenLead(tx, projectId, contact.id);

  // 6. Conversation per (number, contact). `ts` (not arrival time) moves the markers, so out-of-order delivery never
  // moves a "last" time backwards; GREATEST ignores NULL.
  const ts = new Date(input.ts);
  const inbound = input.direction === 'in';
  const [conversation] = await tx
    .insert(waConversations)
    .values({
      projectId,
      numberId: input.numberId,
      contactId: contact.id,
      lastMessageAt: ts,
      lastInboundAt: inbound ? ts : null,
      lastOutboundAt: inbound ? null : ts,
    })
    .onConflictDoUpdate({
      target: [waConversations.numberId, waConversations.contactId],
      set: {
        lastMessageAt: sql`greatest(${waConversations.lastMessageAt}, excluded.last_message_at)`,
        lastInboundAt: sql`greatest(${waConversations.lastInboundAt}, excluded.last_inbound_at)`,
        lastOutboundAt: sql`greatest(${waConversations.lastOutboundAt}, excluded.last_outbound_at)`,
      },
    })
    .returning({ id: waConversations.id, created: sql<boolean>`(xmax = 0)` });
  if (!conversation) throw new Error('conversation upsert returned no row');

  // 7. The message. Under the project lock the only way this inserts nothing is an id that belongs to another client
  // (invisible to us by RLS): a case that should not exist, skipped and alerted by count only (plan §5.6, D8).
  const [row] = await tx
    .insert(waMessages)
    .values({
      projectId,
      conversationId: conversation.id,
      waMessageId: input.waMessageId,
      direction: input.direction,
      origin: input.origin,
      type: input.type,
      text: input.text ?? null,
      ts,
    })
    .onConflictDoNothing({ target: waMessages.waMessageId })
    .returning({ id: waMessages.id });
  if (!row) {
    await reportError({
      source: 'api',
      fingerprint: 'wa.message:collision',
      message: 'a WhatsApp message id already belongs to another client',
      context: { origin: input.origin },
    });
    return done(
      { messageId: NO_MESSAGE, duplicate: true, leadId: null },
      { collision: true, conversationCreated: conversation.created },
    );
  }

  // R7: the photo of an image message, in the same transaction; the worker downloads it after the commit.
  const mediaMessageId = await ensurePhoto(tx, projectId, row.id, input.type, input.media);

  // 8. Lead linking. Only a live customer message can create a lead; history and a business-first chat never do
  // (plan Q1, Q2). Same transaction: the message and its lead are both there or both absent.
  let leadId = openLeadId;
  let afterCommit = nothing;
  if (input.origin === 'customer' && !openLeadId) {
    const lead = await ingestLeadTx(tx, {
      projectId,
      source: 'whatsapp',
      externalId: input.waMessageId, // makes the lead creation itself idempotent
      phone: input.customerPhone,
      name,
      answers: {},
      receivedAt: input.ts,
    });
    leadId = lead.leadId;
    afterCommit = lead.afterCommit;
  }

  // 9. The inbox refresh: a feed row per live message, but only one per new chat for a history import.
  if (input.origin !== 'history' || conversation.created) {
    await emitChange(tx, 'message', projectId, conversation.id);
  }

  return done(
    { messageId: row.id, duplicate: false, leadId },
    { afterCommit, inserted: true, conversationCreated: conversation.created, mediaMessageId },
  );
}

/**
 * The entry point for adapters (CONTRACTS §4): its own system transaction, then the new-lead notifications. A failed
 * notification never undoes a stored message; it is logged and alerted (codes only).
 */
export async function recordMessage(
  raw: RecordMessageInput,
  extra: RecordExtra = {},
): Promise<RecordMessageResult> {
  const input = recordMessageInput.parse(raw);
  const { afterCommit, result, mediaMessageId } = await withSystem(input.projectId, (tx) =>
    recordMessageTx(tx, input, extra),
  );
  if (mediaMessageId) await queueMediaFetch(input.projectId, mediaMessageId);
  await afterCommit().catch((err: unknown) =>
    reportError({
      source: 'api',
      fingerprint: 'recordMessage:notify',
      message: err instanceof Error ? `${err.name}: ${err.message}` : 'notify failed',
      context: { projectId: input.projectId },
    }),
  );
  // History, duplicates and collisions do not arm a timer. The worker path does the same after its own commit.
  if (!result.duplicate && result.leadId && input.origin !== 'history') {
    await onLiveMessage({
      projectId: input.projectId,
      leadId: result.leadId,
      direction: input.direction,
      origin: input.origin,
      ts: new Date(input.ts),
    }).catch((err: unknown) =>
      reportError({
        source: 'api',
        fingerprint: 'recordMessage:automation',
        message: err instanceof Error ? err.name : 'automation failed',
        context: { projectId: input.projectId },
      }),
    );
  }
  return result;
}
