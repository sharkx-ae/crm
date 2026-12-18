import { healthState, leadStatus, msgType } from '../../../contracts/common.ts';
import { type InboxChat, inboxChat } from '../../../contracts/inbox.ts';
import { phoneDisplay } from '../../leads/index.ts';

// Fields copied by name. A column added to the query cannot reach a response unless it is named here.

const KEYS = [
  'conversationId',
  'numberId',
  'numberLabel',
  'contactId',
  'contactName',
  'contactPhone',
  'contactPhoneDisplay',
  'lastMessageAt',
  'lastInboundAt',
  'lastOutboundAt',
  'lastPreview',
  'lastType',
  'lead',
  'numberHealth',
  'unreadCount',
  'starred',
] as const;

const ALLOWED = new Set<string>(KEYS);

export type ChatDbRow = {
  id: string;
  number_id: string;
  number_label: string | null;
  contact_id: string;
  name: string | null;
  phone_e164: string;
  last_message_at: Date | string | null;
  last_inbound_at: Date | string | null;
  last_outbound_at: Date | string | null;
  last_at_us: string;
  number_health: string;
  last_text: string | null;
  last_type: string | null;
  lead_id: string | null;
  lead_status: string | null;
  unread_count: number | string;
  starred: boolean;
};

function isoOf(value: Date | string | null): string | null {
  if (value == null) return null;
  const d = value instanceof Date ? value : new Date(value);
  return d.toISOString();
}

export function assertChatKeys(row: InboxChat): InboxChat {
  const keys = Object.keys(row);
  if (keys.length !== ALLOWED.size || keys.some((k) => !ALLOWED.has(k))) {
    throw new Error('inbox chat projection is outside the allowlist');
  }
  return row;
}

export function toInboxChat(row: ChatDbRow): InboxChat {
  const lastType = msgType.parse(row.last_type ?? 'other');
  const phone = row.phone_e164;
  return assertChatKeys(
    inboxChat.parse({
      conversationId: row.id,
      numberId: row.number_id,
      numberLabel: row.number_label,
      contactId: row.contact_id,
      contactName: row.name,
      contactPhone: phone,
      contactPhoneDisplay: phoneDisplay(phone) ?? phone,
      lastMessageAt: isoOf(row.last_message_at),
      lastInboundAt: isoOf(row.last_inbound_at),
      lastOutboundAt: isoOf(row.last_outbound_at),
      lastPreview: lastType === 'text' ? row.last_text : null,
      lastType,
      lead: row.lead_id ? { id: row.lead_id, status: leadStatus.parse(row.lead_status) } : null,
      numberHealth: healthState.parse(row.number_health),
      unreadCount: Number(row.unread_count),
      starred: Boolean(row.starred),
    }),
  );
}
