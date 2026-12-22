import { sql } from 'drizzle-orm';
import { customType, index, integer, pgTable, text, unique, uuid } from 'drizzle-orm/pg-core';
import { createdAt, pk, tstz, updatedAt } from '../../db/schema/columns.ts';
import {
  directionEnum,
  healthEnum,
  msgTypeEnum,
  originEnum,
  waSyncStateEnum,
} from '../../db/schema/enums.ts';
import { projectRef } from '../../db/schema/refs.ts';
import { users } from '../auth/schema.ts';
import { contacts } from '../contacts/schema.ts';

// Drizzle has no bytea helper in this repo (projects/schema.ts keeps its own for the icon); a photo is a Buffer.
const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType: () => 'bytea',
});

export const waNumbers = pgTable(
  'wa_numbers',
  {
    id: pk(),
    projectId: projectRef(),
    // A number belongs to exactly one client.
    phoneE164: text('phone_e164').notNull().unique(),
    label: text('label'),
    // Webhook routing key (`value.metadata.phone_number_id`): unique across clients, whatever RLS lets a client see.
    phoneNumberId: text('phone_number_id').notNull(),
    // `account_update` webhooks carry only the WABA id; also the token lookup (one token per WABA).
    wabaId: text('waba_id').notNull(),
    syncState: waSyncStateEnum('sync_state').notNull().default('none'),
    syncPct: integer('sync_pct').notNull().default(0),
    // Meta allows the history sync only within 24 h of onboarding; a reconnect restarts the clock (created_at does not).
    onboardedAt: tstz('onboarded_at').notNull().defaultNow(),
    // F3b: health of this one number (a client can hold several; one must not drag the others down). The hub's
    // integrations.status for WhatsApp is the worst of its numbers. `health_reason` is a waHealthReason code.
    health: healthEnum('health').notNull().default('connected'),
    healthReason: text('health_reason'),
    healthAt: tstz('health_at'),
    // F3b history sync bookkeeping: `attempt` = a request started, `contacts`/`history` = Meta accepted it, `last_chunk` =
    // the latest history webhook processed (the stall clock).
    syncContactsAt: tstz('sync_contacts_at'),
    syncHistoryAt: tstz('sync_history_at'),
    syncAttemptAt: tstz('sync_attempt_at'),
    syncLastChunkAt: tstz('sync_last_chunk_at'),
    createdAt: createdAt(),
  },
  (t) => [
    unique('wa_numbers_phone_number_id_unique').on(t.phoneNumberId),
    index('wa_numbers_waba_idx').on(t.wabaId),
    index('wa_numbers_project_created_idx').on(t.projectId, t.createdAt, t.id),
    index('wa_numbers_sync_pending_idx').on(t.id).where(sql`${t.syncState} in ('none', 'syncing')`),
  ],
);

export const waConversations = pgTable(
  'wa_conversations',
  {
    id: pk(),
    projectId: projectRef(),
    numberId: uuid('number_id')
      .notNull()
      .references(() => waNumbers.id, { onDelete: 'cascade' }),
    contactId: uuid('contact_id')
      .notNull()
      .references(() => contacts.id, { onDelete: 'cascade' }),
    lastMessageAt: tstz('last_message_at'),
    // F3b: newest inbound / outbound message time (message ts, not arrival time). Answers "unread" and "no reply" without
    // scanning wa_messages.
    lastInboundAt: tstz('last_inbound_at'),
    lastOutboundAt: tstz('last_outbound_at'),
    createdAt: createdAt(),
  },
  (t) => [
    unique('wa_conversations_number_contact').on(t.numberId, t.contactId),
    index('wa_conversations_project_last_idx').on(t.projectId, t.lastMessageAt),
    index('wa_conversations_project_contact_idx').on(t.projectId, t.contactId),
    index('wa_conversations_project_number_last_idx')
      .on(t.projectId, t.numberId, t.lastMessageAt.desc(), t.id.desc())
      .where(sql`${t.lastMessageAt} is not null`),
    index('wa_conversations_unreplied_idx')
      .on(t.projectId, t.lastInboundAt)
      .where(sql`${t.lastOutboundAt} is null or ${t.lastInboundAt} > ${t.lastOutboundAt}`),
  ],
);

export const waMessages = pgTable(
  'wa_messages',
  {
    id: pk(),
    projectId: projectRef(),
    conversationId: uuid('conversation_id')
      .notNull()
      .references(() => waConversations.id, { onDelete: 'cascade' }),
    waMessageId: text('wa_message_id').notNull().unique(),
    direction: directionEnum('direction').notNull(),
    origin: originEnum('origin').notNull(),
    type: msgTypeEnum('type').notNull().default('text'),
    text: text('text'),
    ts: tstz('ts').notNull(),
    // R8: delivery state of a message staff sent from the CRM (origin `crm`); null on every other row. The row is stored
    // `pending` with the placeholder wamid `crm:<id>`, which the send job replaces with Meta's id.
    status: text('status', { enum: ['pending', 'sent', 'delivered', 'read', 'failed'] }),
    statusAt: tstz('status_at'),
    // A waSendFailure code, never a Meta payload.
    errorCode: text('error_code'),
    sentBy: uuid('sent_by').references(() => users.id, { onDelete: 'set null' }),
    clientRequestId: uuid('client_request_id'),
    createdAt: createdAt(),
  },
  (t) => [
    unique('wa_messages_conversation_request_unique').on(t.conversationId, t.clientRequestId),
    index('wa_messages_conversation_ts_idx').on(t.conversationId, t.ts),
    index('wa_messages_conversation_ts_desc_idx').on(t.conversationId, t.ts.desc(), t.id.desc()),
    index('wa_messages_conversation_dir_ts_idx').on(t.conversationId, t.direction, t.ts),
    index('wa_messages_text_trgm_idx')
      .using('gin', t.text.op('gin_trgm_ops'))
      .where(sql`${t.text} is not null`),
  ],
);

/**
 * A WhatsApp Business app name that arrived before any chat, so there was no contact to put it on.
 * Applied when the contact is created; never a contact of its own, and clients cannot read it.
 */
export const waPendingNames = pgTable(
  'wa_pending_names',
  {
    id: pk(),
    projectId: projectRef(),
    phoneE164: text('phone_e164').notNull(),
    name: text('name').notNull(),
    createdAt: createdAt(),
  },
  (t) => [unique('wa_pending_names_project_phone').on(t.projectId, t.phoneE164)],
);

/**
 * R8: a delivery receipt that arrived before the send job stored Meta's id for the message, so it matched no row. The job
 * applies and removes it right after storing the id (under the same advisory lock), so a "delivered" or "read" is never
 * lost. Written only while a staff reply is still `pending`; swept after an hour. Clients never read it (client_access none).
 */
export const waOrphanStatuses = pgTable(
  'wa_orphan_statuses',
  {
    id: pk(),
    projectId: projectRef(),
    waMessageId: text('wa_message_id').notNull(),
    status: text('status', { enum: ['sent', 'delivered', 'read', 'failed'] }).notNull(),
    // Meta's first error code of a `failed` receipt (a number, never text).
    code: integer('code'),
    createdAt: createdAt(),
  },
  (t) => [
    unique('wa_orphan_statuses_wamid_status').on(t.waMessageId, t.status),
    index('wa_orphan_statuses_project_created_idx').on(t.projectId, t.createdAt),
  ],
);

/** Per user, per conversation: this person has read everything up to last_read_at. */
export const waConversationReads = pgTable(
  'wa_conversation_reads',
  {
    id: pk(),
    projectId: projectRef(),
    conversationId: uuid('conversation_id')
      .notNull()
      .references(() => waConversations.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    lastReadAt: tstz('last_read_at').notNull(),
    updatedAt: updatedAt(),
  },
  (t) => [unique('wa_conversation_reads_conversation_user').on(t.conversationId, t.userId)],
);

/** R9: per user, per conversation: this person starred the chat. A row exists only while it is starred. */
export const waConversationStars = pgTable(
  'wa_conversation_stars',
  {
    id: pk(),
    projectId: projectRef(),
    conversationId: uuid('conversation_id')
      .notNull()
      .references(() => waConversations.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  (t) => [
    unique('wa_conversation_stars_conversation_user').on(t.conversationId, t.userId),
    index('wa_conversation_stars_user_idx').on(t.projectId, t.userId),
  ],
);

/**
 * R7/R15: the file (photo, video, voice note, document) of a media message, stored in Postgres (no object storage). One row per message, inserted `pending`
 * with the Meta media id in the message's own transaction; the worker fills `bytes` and sets `ready`, or `failed` (the
 * thread then keeps the typed label). Cascades with the message, so deleting a chat or a number removes its photos.
 * `client_access: read` like wa_messages (migration). List queries never select `bytes`.
 */
export const waMedia = pgTable(
  'wa_media',
  {
    messageId: uuid('message_id')
      .primaryKey()
      .references(() => waMessages.id, { onDelete: 'cascade' }),
    projectId: projectRef(),
    mediaId: text('media_id').notNull(),
    mime: text('mime'),
    bytes: bytea('bytes'),
    size: integer('size'),
    // R15: the cleaned file name of a document (customer content: shown in the thread, never logged).
    fileName: text('file_name'),
    status: text('status', { enum: ['pending', 'ready', 'failed'] })
      .notNull()
      .default('pending'),
    attempts: integer('attempts').notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [
    // The sweep reads only the rows still waiting.
    index('wa_media_pending_idx').on(t.createdAt).where(sql`${t.status} = 'pending'`),
    index('wa_media_project_idx').on(t.projectId),
  ],
);
