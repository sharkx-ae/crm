// GENERATED from api/src/contracts by scripts/sync-contracts.mjs. Do not edit; change the source and re-run the script.
import { z } from 'zod';
import {
  direction,
  e164,
  healthState,
  iso,
  leadStatus,
  msgType,
  origin,
  waSyncState,
} from './common.ts';

// F3a (plan §2.2): WhatsApp onboarding by Embedded Signup v5, QR path (Coexistence) only.
// Graph ids are numeric strings.
export const metaId = z.string().regex(/^\d{1,32}$/);

// `FINISH` is a new Cloud API number (no QR); the api refuses it with `qr_only`.
export const waSignupEvent = z.enum(['FINISH', 'FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING']);

// The browser's half of the signup: the code from FB.login plus the v5 session info. Both are hints the server
// re-checks against the token and the WABA's own number list. The project id is in the path.
export const waConnectRequest = z.object({
  code: z.string().min(1).max(2048),
  event: waSignupEvent,
  messagingAccountIds: z.array(metaId).min(1).max(10),
  phoneNumberId: metaId,
  isOnBizApp: z.boolean(),
});

// F3b: why a number is not `connected`. Codes only (the UI translates them); never a phone number or Meta payload.
export const waHealthReason = z.enum([
  'disconnected',
  're_registered',
  'number_changed',
  'downgraded',
  'inactivity',
  'companion_inactivity',
  'offboarded',
  'restricted',
  'deleted',
  'token_rejected',
  'token_expired',
  'token_expiring',
  'permission_removed',
  // R4: someone who manages the client disconnected this number in the CRM. Chats stay; new messages are not recorded.
  'disconnected_by_user',
]);

// Client-safe as is: no WABA id, no phone number id, no token data.
export const waNumber = z.object({
  id: z.uuid(),
  phoneE164: e164,
  label: z.string().nullable(),
  syncState: waSyncState,
  syncPct: z.number().int().min(0).max(100),
  onboardedAt: iso,
  health: healthState,
  healthReason: waHealthReason.nullable(),
  // True when the health is not `connected` or the history sync was missed: the UI offers Reconnect.
  needsReconnect: z.boolean(),
});

// F3b chat read shapes for the inbox (F3c). Strict on purpose: no owner, stage, notes, wamid, WABA or number ids.
export const waChatSummary = z
  .object({
    conversationId: z.uuid(),
    numberId: z.uuid(),
    numberLabel: z.string().nullable(),
    contactId: z.uuid(),
    contactName: z.string().nullable(),
    contactPhone: e164,
    lastMessageAt: iso.nullable(),
    lastInboundAt: iso.nullable(),
    lastOutboundAt: iso.nullable(),
    // Text of the last message; null for media.
    lastPreview: z.string().nullable(),
    lastType: msgType,
    // The contact's open lead, else null: a history-only chat has none.
    lead: z.object({ id: z.uuid(), status: leadStatus }).nullable(),
    numberHealth: healthState,
  })
  .strict();

// R7: only `ready` shows the picture; `pending` and `failed` keep the typed label.
export const waMediaState = z.enum(['pending', 'ready', 'failed']);

// R8: delivery state of a message staff sent from the CRM (null on every other message).
export const waMessageStatus = z.enum(['pending', 'sent', 'delivered', 'read', 'failed']);
// Why a send failed. Codes only: the UI translates them. `retryable` ones show Retry.
export const waSendFailure = z.enum([
  'window_closed',
  'not_on_whatsapp',
  'rate_limit',
  'quality_limit',
  'number_not_connected',
  'payment',
  // R15: Meta refused the file itself (type, size or content). Retrying the same file cannot pass.
  'file_rejected',
  'unavailable',
  // The call to Meta timed out or dropped, so the message may or may not have been delivered. Never resent on its own.
  'unconfirmed',
  'unknown',
]);
export const WA_MAX_TEXT = 4096;
// R8: free-form messages are allowed only this long after the customer's last message.
export const WA_WINDOW_MS = 24 * 60 * 60 * 1000;

export const waSendRequest = z.object({
  text: z
    .string()
    .max(WA_MAX_TEXT)
    .refine((t) => t.trim().length > 0),
  // Makes a double click a no-op: the same id returns the message already queued.
  clientRequestId: z.uuid(),
});
// R15: one file per message. The body of the request is the raw bytes (octet-stream); these are the query parameters.
export const WA_MAX_CAPTION = 1024;
export const WA_MAX_FILE_BYTES = 16 * 1024 * 1024;
export const waSendMediaRequest = z.object({
  clientRequestId: z.uuid(),
  // The browser's name for the file: cleaned by the api, never trusted for the type.
  fileName: z.string().min(1).max(255),
  caption: z.string().max(WA_MAX_CAPTION).optional(),
});
export const waSendResponse = z.object({
  messageId: z.uuid(),
  status: waMessageStatus,
  duplicate: z.boolean(),
});

// R15: the file of a media message (null on every other message). Customer content: shown, never logged.
export const waFileInfo = z
  .object({
    name: z.string().max(120).nullable(),
    size: z.number().int().min(0),
    mime: z.string(),
  })
  .strict();

export const waChatMessage = z
  .object({
    id: z.uuid(),
    direction,
    origin,
    type: msgType,
    text: z.string().nullable(),
    ts: iso,
    // R7: the photo state of an `image` message (null for every other type). The bytes come from the media route.
    media: waMediaState.nullish(),
    // R15: name, size and type of the stored file (photo, video, voice note, document); null for other types.
    file: waFileInfo.nullish(),
    // R8: only on messages sent from the CRM.
    status: waMessageStatus.nullish(),
    failure: waSendFailure.nullish(),
  })
  .strict();

export const waChatsPage = z.object({
  chats: z.array(waChatSummary),
  nextCursor: z.string().nullable(),
});

// Newest first; the next page goes upward in time.
export const waThreadPage = z.object({
  messages: z.array(waChatMessage),
  nextCursor: z.string().nullable(),
});

// `ready` is false while Meta is not configured on the api; `limited` is the unverified-business notice.
export const waNumbersResponse = z.object({
  numbers: z.array(waNumber),
  connect: z.object({ ready: z.boolean(), limited: z.boolean() }),
});

// Only the numbers this connect added or refreshed.
export const waConnectResponse = z.object({ numbers: z.array(waNumber) });

// R7: a stored photo, served by the BFF. Only these types are ever stored or served (no svg, no html).
// R15: video, audio and documents join the photos. Never svg, html, scripts or archives.
export const waMediaType = z.enum([
  'image/jpeg',
  'image/png',
  'image/webp',
  'video/mp4',
  'video/3gpp',
  'audio/ogg',
  'audio/mpeg',
  'audio/mp4',
  'audio/aac',
  'audio/amr',
  'application/pdf',
  'text/plain',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
]);
export const waMediaResponse = z.object({
  mediaType: waMediaType,
  bytes: z.string().min(1),
  // R15: a document is always a download. Missing means attachment (the safe default).
  disposition: z.enum(['inline', 'attachment']).optional(),
  fileName: z.string().max(120).nullish(),
});

// R7: what deleting a number removes (shown in the confirmation) and what it removed (the response).
export const waNumberDeleteCounts = z.object({
  chats: z.number().int().min(0),
  messages: z.number().int().min(0),
  // R15: every stored file (photos, video, voice notes, documents).
  files: z.number().int().min(0),
  contacts: z.number().int().min(0),
});

export type WaConnectRequest = z.infer<typeof waConnectRequest>;
export type WaHealthReason = z.infer<typeof waHealthReason>;
export type WaNumber = z.infer<typeof waNumber>;
export type WaChatSummary = z.infer<typeof waChatSummary>;
export type WaChatMessage = z.infer<typeof waChatMessage>;
export type WaChatsPage = z.infer<typeof waChatsPage>;
export type WaThreadPage = z.infer<typeof waThreadPage>;
export type WaNumbersResponse = z.infer<typeof waNumbersResponse>;
export type WaConnectResponse = z.infer<typeof waConnectResponse>;
export type WaMediaResponse = z.infer<typeof waMediaResponse>;
export type WaMediaState = z.infer<typeof waMediaState>;
export type WaMessageStatus = z.infer<typeof waMessageStatus>;
export type WaSendFailure = z.infer<typeof waSendFailure>;
export type WaSendRequest = z.infer<typeof waSendRequest>;
export type WaFileInfo = z.infer<typeof waFileInfo>;
export type WaSendMediaRequest = z.infer<typeof waSendMediaRequest>;
export type WaSendResponse = z.infer<typeof waSendResponse>;
export type WaNumberDeleteCounts = z.infer<typeof waNumberDeleteCounts>;
