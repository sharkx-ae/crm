import { z } from 'zod';
import type { direction, msgType } from '../../contracts/common.ts';
import { normalisePhone } from '../leads/index.ts';
import { cleanFileName } from './file-type.ts';

type Direction = z.infer<typeof direction>;
type MsgType = z.infer<typeof msgType>;

// F3b (plan §0, §4.1, §5.2): pure parsing of Meta's WhatsApp webhooks. No database, no logging, no network.
//
// Every Meta shape here is hand-built and fixture-verified only (plan §0). So every item is parsed on its own with
// `safeParse` and loose objects: one bad item is skipped and counted, never thrown, and unknown keys are kept. Nothing in
// this file may log or return a phone number, a name or a message body inside an error or a count.

/** Counts by reason code: the only thing that leaves a parser besides the normalised items. */
export type Counts = Record<string, number>;
const bump = (c: Counts, key: string, n = 1): void => {
  if (n > 0) c[key] = (c[key] ?? 0) + n;
};

const MAX_TEXT = 8000;
const EARLIEST = Date.UTC(2009, 0, 1) / 1000; // WhatsApp's first year; anything older is not a real timestamp
const MAX_AHEAD_SECONDS = 2 * 24 * 3600;

// ---- small pure helpers ----------------------------------------------------------------------------------------------

/**
 * Epoch seconds (a string in Meta's payloads, sometimes a number) → ISO string. Not numeric, before 2009 or more than two
 * days ahead of `now` → the fallback (the stored row's arrival time).
 */
export function tsToIso(raw: unknown, fallback: Date, now: Date = new Date()): string {
  const n =
    typeof raw === 'number'
      ? raw
      : typeof raw === 'string' && /^\d{1,12}$/.test(raw)
        ? Number(raw)
        : Number.NaN;
  if (!Number.isFinite(n) || n < EARLIEST || n > now.getTime() / 1000 + MAX_AHEAD_SECONDS) {
    return fallback.toISOString();
  }
  return new Date(n * 1000).toISOString();
}

/**
 * A customer id from Meta (`wa_id`, `from`, `to`, a thread id) → E.164, or null. Meta sends digits without a `+`. A group id
 * (`...@g.us`), a user id (BSUID) and anything else that is not a plain number is null, as is a number libphonenumber does
 * not consider valid.
 */
export function customerPhone(waId: unknown, city: string | null = null): string | null {
  if (typeof waId !== 'string') return null;
  const raw = waId.trim();
  if (!/^\+?\d{7,15}$/.test(raw)) return null;
  const out = normalisePhone(`+${raw.replace(/\D/g, '')}`, city);
  return out?.valid ? out.e164 : null;
}

const digitsOf = (v: unknown): string => (typeof v === 'string' ? v.replace(/\D/g, '') : '');
const str = (v: unknown): string | undefined =>
  typeof v === 'string' && v.length > 0 ? v : typeof v === 'number' ? String(v) : undefined;
const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const cap = (s: string): string => (s.length > MAX_TEXT ? s.slice(0, MAX_TEXT) : s);
/** Stored text never holds a NUL (Postgres refuses it) and is never only whitespace. */
const clean = (s: string | undefined): string | null => {
  if (s === undefined) return null;
  const t = cap(s.replaceAll('\u0000', ''));
  return t.trim() ? t : null;
};

/**
 * R7/R15: the Meta media id, mime and (documents) file name of a photo, video, voice note or document. Kept for the
 * worker; never logged, never in a response except the cleaned name the thread shows.
 */
export type MediaRef = { id: string; mime?: string; fileName?: string };

export type TypeMapping = {
  type: MsgType;
  text: string | null;
  /** Set for `image`, `video`, `audio` and `document` (R7, R15): stickers and locations stay a typed label. */
  media?: MediaRef;
  /** Set when `type` is `other`: Meta's own kind name (letters and underscores only), for the counts in the logs. */
  kind?: string;
  /** Set for message kinds F3b does not store (Q6: customer edit/revoke; reactions): counted, not stored. */
  ignore?: 'reaction' | 'edit' | 'revoke' | 'poll_update' | 'pin' | 'keep_in_chat';
};

const MEDIA = new Set(['sticker']);

/** The message kind and its text, from a message item (`type` plus the content under the type's own name). */
export function mapType(type: unknown, item: Record<string, unknown>): TypeMapping {
  const kind = typeof type === 'string' ? type : '';
  const content = isRecord(item[kind]) ? item[kind] : {};
  switch (kind) {
    case 'reaction':
    case 'edit':
    case 'revoke':
      return { type: 'other', text: null, ignore: kind };
    case 'text':
      return { type: 'text', text: clean(str(content.body)) };
    case 'location':
      return { type: 'location', text: null };
    // Meta's own readable text for these (a number change notice, the note of a catalog order).
    case 'system':
      if (clean(str(content.body))) return { type: 'text', text: clean(str(content.body)) };
      return { type: 'other', text: null, kind: 'system' };
    case 'order':
      if (clean(str(content.text))) return { type: 'text', text: clean(str(content.text)) };
      return { type: 'other', text: null, kind: 'order' };
    // Meta names what it could not pass on (poll, gif, link_preview, pin ...): kept as the kind in the counts.
    case 'unsupported': {
      const sub = str(content.type)
        ?.toLowerCase()
        .replace(/[^a-z_]/g, '')
        .slice(0, 30);
      // A reaction, an edit, a poll vote, a pin and "keep in chat" are events, not messages: Meta may send them as
      // `unsupported`. They get the same treatment as the real reaction and edit (counted, not stored).
      if (
        sub === 'reaction' ||
        sub === 'edit' ||
        sub === 'poll_update' ||
        sub === 'pin' ||
        sub === 'keep_in_chat'
      ) {
        return { type: 'other', text: null, ignore: sub };
      }
      return { type: 'other', text: null, kind: sub ? `unsupported_${sub}` : 'unsupported' };
    }
    case 'button':
      return { type: 'text', text: clean(str(content.text)) };
    case 'interactive': {
      const reply = isRecord(content.button_reply)
        ? content.button_reply
        : isRecord(content.list_reply)
          ? content.list_reply
          : {};
      return { type: 'text', text: clean(str(reply.title)) };
    }
    default:
      if (kind === 'image' || kind === 'video' || kind === 'audio' || kind === 'document') {
        const id = str(content.id)?.trim();
        const mime = str(content.mime_type)?.trim().slice(0, 100);
        const fileName = kind === 'document' ? cleanFileName(str(content.filename)) : null;
        return {
          type: kind,
          // Audio has no caption in WhatsApp.
          text: kind === 'audio' ? null : clean(str(content.caption)),
          ...(id && id.length <= 256
            ? {
                media: {
                  id,
                  ...(mime ? { mime } : {}),
                  ...(fileName ? { fileName } : {}),
                },
              }
            : {}),
        };
      }
      if (MEDIA.has(kind)) {
        return { type: kind as MsgType, text: clean(str(content.caption)) };
      }
      // media_placeholder, order, contacts, system, unsupported and anything new: a typed placeholder.
      return {
        type: 'other',
        text: null,
        kind:
          kind
            .toLowerCase()
            .replace(/[^a-z_]/g, '')
            .slice(0, 40) || 'unknown',
      };
  }
}

// ---- envelope --------------------------------------------------------------------------------------------------------

export type WaChange = { wabaId: string; field: string; value: Record<string, unknown> };
export type Envelope =
  | { ok: true; object: string; changes: WaChange[]; skippedEntries: number }
  | { ok: false };

const envelopeShape = z.looseObject({ object: z.string(), entry: z.array(z.unknown()) });
const entryShape = z.looseObject({
  id: z.union([z.string(), z.number()]).transform(String),
  changes: z.array(z.unknown()).default([]),
});
const changeShape = z.looseObject({ field: z.string(), value: z.looseObject({}) });

/** The outer shape of every Meta webhook. `{ ok: false }` is a body that is not an envelope at all. */
export function parseEnvelope(payload: unknown): Envelope {
  const env = envelopeShape.safeParse(payload);
  if (!env.success) return { ok: false };
  const changes: WaChange[] = [];
  let skippedEntries = 0;
  for (const raw of env.data.entry) {
    const entry = entryShape.safeParse(raw);
    if (!entry.success) {
      skippedEntries++;
      continue;
    }
    for (const rawChange of entry.data.changes) {
      const change = changeShape.safeParse(rawChange);
      if (!change.success) {
        skippedEntries++;
        continue;
      }
      changes.push({
        wabaId: entry.data.id,
        field: change.data.field,
        value: change.data.value as Record<string, unknown>,
      });
    }
  }
  return { ok: true, object: env.data.object, changes, skippedEntries };
}

/** `value.metadata.phone_number_id`: the routing key of messages, echoes, history and state sync. */
export function phoneNumberIdOf(value: Record<string, unknown>): string | null {
  const meta = value.metadata;
  return isRecord(meta) ? (str(meta.phone_number_id) ?? null) : null;
}

/** Digits of `value.metadata.display_phone_number` (the business number), for the direction rule. */
const businessDigitsOf = (value: Record<string, unknown>): string =>
  isRecord(value.metadata) ? digitsOf(value.metadata.display_phone_number) : '';

// ---- messages -------------------------------------------------------------------------------------------------------

export type NormalizedMessage = {
  waMessageId: string;
  direction: Direction;
  /** E.164, already validated. */
  customerPhone: string;
  ts: string;
  type: MsgType;
  text: string | null;
  /** The customer's WhatsApp profile name, live messages only. */
  contactName: string | null;
  /** R7: the photo to download, for `image` messages that carry a media id. */
  media?: MediaRef;
  /** Meta's kind name when `type` is `other` (counted in the logs, never stored). */
  otherKind?: string;
};

export type ParsedMessages = {
  messages: NormalizedMessage[];
  /** Items dropped for a reason code (`no_phone`, `bad_item`). */
  skipped: Counts;
  /** Items seen and deliberately not stored (`reaction`, `edit`, `revoke`, `statuses`, `errors`). */
  ignored: Counts;
};

export type ParseContext = { receivedAt: Date; now?: Date };

const itemShape = z.looseObject({
  id: z.string().min(1).max(512),
  type: z.string().default('unknown'),
  timestamp: z.union([z.string(), z.number()]).optional(),
  from: z.string().optional(),
  to: z.string().optional(),
});

const empty = (): ParsedMessages => ({ messages: [], skipped: {}, ignored: {} });
const listOf = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/** Customer profile names by `wa_id`, from `value.contacts[]` (live messages only). */
function profileNames(value: Record<string, unknown>): Map<string, string> {
  const out = new Map<string, string>();
  for (const c of listOf(value.contacts)) {
    if (!isRecord(c)) continue;
    const id = digitsOf(c.wa_id);
    const name = isRecord(c.profile) ? clean(str(c.profile.name)) : null;
    if (id && name) out.set(id, name);
  }
  return out;
}

/** `field: messages`: customer messages (`direction in`). `statuses[]` and `errors[]` are counted and ignored. */
export function parseMessagesChange(
  value: Record<string, unknown>,
  ctx: ParseContext,
): ParsedMessages {
  const out = empty();
  bump(out.ignored, 'statuses', listOf(value.statuses).length);
  bump(out.ignored, 'errors', listOf(value.errors).length);
  const names = profileNames(value);
  for (const raw of listOf(value.messages)) {
    const item = itemShape.safeParse(raw);
    if (!item.success) {
      bump(out.skipped, 'bad_item');
      continue;
    }
    const m = item.data as z.infer<typeof itemShape> & Record<string, unknown>;
    const mapped = mapType(m.type, m);
    if (mapped.ignore) {
      bump(out.ignored, mapped.ignore);
      continue;
    }
    const phone = customerPhone(m.from);
    if (!phone) {
      bump(out.skipped, 'no_phone');
      continue;
    }
    out.messages.push({
      waMessageId: m.id,
      direction: 'in',
      customerPhone: phone,
      ts: tsToIso(m.timestamp, ctx.receivedAt, ctx.now),
      type: mapped.type,
      text: mapped.text,
      contactName: names.get(digitsOf(m.from)) ?? null,
      ...(mapped.media ? { media: mapped.media } : {}),
      ...(mapped.kind ? { otherKind: mapped.kind } : {}),
    });
  }
  return out;
}

/** `field: smb_message_echoes`: messages the business sent from the WhatsApp Business app (`direction out`, customer = `to`). */
export function parseEchoesChange(
  value: Record<string, unknown>,
  ctx: ParseContext,
): ParsedMessages {
  const out = empty();
  for (const raw of listOf(value.message_echoes)) {
    const item = itemShape.safeParse(raw);
    if (!item.success) {
      bump(out.skipped, 'bad_item');
      continue;
    }
    const m = item.data as z.infer<typeof itemShape> & Record<string, unknown>;
    const mapped = mapType(m.type, m);
    if (mapped.ignore) {
      bump(out.ignored, mapped.ignore);
      continue;
    }
    const phone = customerPhone(m.to); // `to` is absent when Meta cannot give a phone (new identity model)
    if (!phone) {
      bump(out.skipped, 'no_phone');
      continue;
    }
    out.messages.push({
      waMessageId: m.id,
      direction: 'out',
      customerPhone: phone,
      ts: tsToIso(m.timestamp, ctx.receivedAt, ctx.now),
      type: mapped.type,
      text: mapped.text,
      contactName: null,
      ...(mapped.media ? { media: mapped.media } : {}),
      ...(mapped.kind ? { otherKind: mapped.kind } : {}),
    });
  }
  return out;
}

// ---- history --------------------------------------------------------------------------------------------------------

export type HistoryEntry = {
  phase: number | null;
  chunkOrder: number | null;
  /** 0..100, null when the chunk has no metadata. */
  progress: number | null;
  /** Meta error codes (only `2593109` has a meaning: the business declined to share history). */
  errors: number[];
  threads: { customerPhone: string; messages: NormalizedMessage[] }[];
};

/** A business media follow-up that names no customer: merge into the existing wamid, never create a chat. */
export type HistoryUpgrade = {
  waMessageId: string;
  type: MsgType;
  text: string | null;
  media?: MediaRef;
};

export type ParsedHistory = {
  entries: HistoryEntry[];
  /**
   * The media follow-up: `field: history` with `value.messages[]` directly (no thread). A customer `from` is stored
   * as inbound. A business `from` with a customer `to` is stored as outbound.
   */
  loose: NormalizedMessage[];
  /** Business `from` and no customer `to`: upgrade an existing row only. */
  upgrades: HistoryUpgrade[];
  skipped: Counts;
  ignored: Counts;
};

const intOrNull = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v)
    ? Math.trunc(v)
    : typeof v === 'string' && /^-?\d{1,9}$/.test(v)
      ? Number(v)
      : null;

const clampPct = (n: number | null): number | null =>
  n === null ? null : Math.min(100, Math.max(0, n));

function historyMessage(
  m: z.infer<typeof itemShape> & Record<string, unknown>,
  direction: Direction,
  phone: string,
  ctx: ParseContext,
): NormalizedMessage | null {
  const mapped = mapType(m.type, m);
  if (mapped.ignore) return null;
  return {
    waMessageId: m.id,
    direction,
    customerPhone: phone,
    ts: tsToIso(m.timestamp, ctx.receivedAt, ctx.now),
    type: mapped.type,
    text: mapped.text,
    contactName: null,
    ...(mapped.media ? { media: mapped.media } : {}),
    ...(mapped.kind ? { otherKind: mapped.kind } : {}),
  };
}

/**
 * `field: history`. Each `history[]` entry is a chunk (`metadata {phase, chunk_order, progress}`, `threads[]`) or an error
 * (`errors[]`). Direction rule (A13): a message is inbound when its `from` equals the thread's customer id, else outbound.
 * A thread with no phone-like id (a group, or the new identity model without a phone) is skipped as `no_phone`.
 */
export function parseHistoryChange(
  value: Record<string, unknown>,
  ctx: ParseContext,
): ParsedHistory {
  const out: ParsedHistory = { entries: [], loose: [], upgrades: [], skipped: {}, ignored: {} };

  for (const rawEntry of listOf(value.history)) {
    if (!isRecord(rawEntry)) {
      bump(out.skipped, 'bad_item');
      continue;
    }
    const meta = isRecord(rawEntry.metadata) ? rawEntry.metadata : {};
    const entry: HistoryEntry = {
      phase: intOrNull(meta.phase),
      chunkOrder: intOrNull(meta.chunk_order),
      progress: clampPct(intOrNull(meta.progress)),
      errors: listOf(rawEntry.errors)
        .map((e) => (isRecord(e) ? intOrNull(e.code) : null))
        .filter((c): c is number => c !== null),
      threads: [],
    };
    for (const rawThread of listOf(rawEntry.threads)) {
      if (!isRecord(rawThread)) {
        bump(out.skipped, 'bad_item');
        continue;
      }
      const messages = listOf(rawThread.messages);
      const phone = customerPhone(rawThread.id);
      if (!phone) {
        bump(out.skipped, 'no_phone', messages.length || 1);
        continue;
      }
      const threadDigits = digitsOf(rawThread.id);
      const thread = { customerPhone: phone, messages: [] as NormalizedMessage[] };
      for (const raw of messages) {
        const item = itemShape.safeParse(raw);
        if (!item.success) {
          bump(out.skipped, 'bad_item');
          continue;
        }
        const m = item.data as z.infer<typeof itemShape> & Record<string, unknown>;
        const inbound = digitsOf(m.from) === threadDigits || typeof m.from_user_id === 'string';
        const normalised = historyMessage(m, inbound ? 'in' : 'out', phone, ctx);
        if (!normalised) {
          bump(out.ignored, mapType(m.type, m).ignore ?? 'other');
          continue;
        }
        thread.messages.push(normalised);
      }
      entry.threads.push(thread);
    }
    out.entries.push(entry);
  }

  // The media follow-up (A5): messages straight under `value`, from the customer.
  const business = businessDigitsOf(value);
  for (const raw of listOf(value.messages)) {
    const item = itemShape.safeParse(raw);
    if (!item.success) {
      bump(out.skipped, 'bad_item');
      continue;
    }
    const m = item.data as z.infer<typeof itemShape> & Record<string, unknown>;
    // A follow-up sent by the business has the business number in `from`. The customer is `to` when Meta sends it.
    // With no `to`, the only safe action is to upgrade a row we already stored for this wamid.
    if (business !== '' && digitsOf(m.from) === business) {
      const to = customerPhone(m.to);
      if (!to) {
        const mapped = mapType(m.type, m);
        if (mapped.ignore) bump(out.ignored, mapped.ignore);
        else {
          out.upgrades.push({
            waMessageId: m.id,
            type: mapped.type,
            text: mapped.text,
            ...(mapped.media ? { media: mapped.media } : {}),
            ...(mapped.kind ? { otherKind: mapped.kind } : {}),
          });
        }
        continue;
      }
      const outbound = historyMessage(m, 'out', to, ctx);
      if (!outbound) {
        bump(out.ignored, mapType(m.type, m).ignore ?? 'other');
        continue;
      }
      out.loose.push(outbound);
      continue;
    }
    const phone = customerPhone(m.from);
    if (!phone) {
      bump(out.skipped, 'no_phone');
      continue;
    }
    const normalised = historyMessage(m, 'in', phone, ctx);
    if (!normalised) {
      bump(out.ignored, mapType(m.type, m).ignore ?? 'other');
      continue;
    }
    out.loose.push(normalised);
  }
  return out;
}

// ---- contacts state sync -------------------------------------------------------------------------------------------

export type StateSyncContact = {
  customerPhone: string;
  name: string | null;
  action: 'add' | 'remove';
};
export type ParsedStateSync = { contacts: StateSyncContact[]; skipped: Counts; ignored: Counts };

/** `field: smb_app_state_sync`: the Business app's address book. Only `type: contact` items are read. */
export function parseStateSync(value: Record<string, unknown>): ParsedStateSync {
  const out: ParsedStateSync = { contacts: [], skipped: {}, ignored: {} };
  for (const raw of listOf(value.state_sync)) {
    if (!isRecord(raw)) {
      bump(out.skipped, 'bad_item');
      continue;
    }
    if (raw.type !== 'contact' || !isRecord(raw.contact)) {
      bump(out.ignored, 'not_contact');
      continue;
    }
    const action = raw.action === 'add' || raw.action === 'remove' ? raw.action : null;
    if (!action) {
      bump(out.ignored, 'unknown_action');
      continue;
    }
    const phone = customerPhone(raw.contact.phone_number);
    if (!phone) {
      bump(out.skipped, 'no_phone');
      continue;
    }
    out.contacts.push({
      customerPhone: phone,
      name: clean(str(raw.contact.full_name)) ?? clean(str(raw.contact.first_name)),
      action,
    });
  }
  return out;
}

// ---- account_update ------------------------------------------------------------------------------------------------

export type ParsedAccountUpdate = {
  event: string;
  /**
   * Accounts the event may be about, best first: `waba_info.waba_id`, then the entry id (in Meta's partner examples the
   * entry id is not the WABA; for events without `waba_info` it is).
   */
  wabaCandidates: string[];
  /** `disconnection_info.reason`, `PARTNER_REMOVED` only and only when the business used both app and Cloud API. */
  reason: string | null;
  initiatedBy: string | null;
  /** `ban_info.waba_ban_state` of `DISABLED_UPDATE`: DISABLE, REINSTATE or SCHEDULE_FOR_DISABLE. */
  banState: string | null;
};

const code = (v: unknown): string | null =>
  typeof v === 'string' && /^[A-Za-z0-9_]{1,64}$/.test(v) ? v : null;

/** `field: account_update`. `null` when the change has no event name. */
export function parseAccountUpdate(
  entryWabaId: string,
  value: Record<string, unknown>,
): ParsedAccountUpdate | null {
  const event = code(value.event);
  if (!event) return null;
  const info = isRecord(value.waba_info) ? value.waba_info : {};
  const disconnection = isRecord(value.disconnection_info) ? value.disconnection_info : {};
  const ban = isRecord(value.ban_info) ? value.ban_info : {};
  const candidates = [str(info.waba_id), entryWabaId].filter((x): x is string => !!x);
  return {
    event,
    wabaCandidates: [...new Set(candidates)],
    reason: code(disconnection.reason),
    initiatedBy: code(disconnection.initiated_by),
    banState: code(ban.waba_ban_state),
  };
}
