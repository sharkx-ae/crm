import integrations from '../../../messages/en/integrations.json';
import type { IconName } from '../../components/ui/icon.tsx';
import type { HealthState } from '../../contracts/common.ts';
import type { HubCard, HubPlatform } from '../../contracts/hub.ts';
import type { WaNumber } from '../../contracts/whatsapp.ts';
import { t } from '../i18n/index.ts';

// The connector cards of the phone (M16 S1), with the web's rules (web/src/components/integrations/hub-grid.tsx): the
// same order, the same words for a note and a reason, the same list of what can be taken apart.

/** The order of the cards: the channels in use first, then the ones still waiting for platform access. */
export const ORDER: readonly HubPlatform[] = [
  'whatsapp',
  'meta',
  'google',
  'website',
  'csv',
  'tiktok',
  'linkedin',
  'snapchat',
];

/** Connectors the api can take apart (L6, R4). WhatsApp disconnects from a number's own row. */
export const DISCONNECTABLE: readonly HubPlatform[] = [
  'meta',
  'snapchat',
  'google',
  'tiktok',
  'linkedin',
];

export const platformOf = (value: string): HubPlatform | null =>
  (ORDER as readonly string[]).includes(value) ? (value as HubPlatform) : null;

/** The cards in the web's order, whatever order the api sent them in. A card the web does not know goes last. */
export function orderCards<T extends { platform: HubPlatform }>(cards: readonly T[]): T[] {
  const rank = (p: HubPlatform) => {
    const i = ORDER.indexOf(p);
    return i === -1 ? ORDER.length : i;
  };
  return [...cards].sort((a, b) => rank(a.platform) - rank(b.platform));
}

/** A health is always an icon and a word, never colour alone (M16 S1). */
export const HEALTH_ICON: Record<HealthState, IconName> = {
  connected: 'check',
  needs_attention: 'alert',
  broken: 'close',
  not_connected: 'offline',
};

const has = (group: object, key: string): boolean => Object.hasOwn(group, key);

/** The plain-words note the api names by key (`integrations.note.<key>`), or null when the key is not one the app knows. */
export const noteText = (key: string | null): string | null =>
  key && has(integrations.note, key)
    ? t(`integrations.note.${key as keyof typeof integrations.note}`)
    : null;

/** Why Connect is off (`integrations.reason.<key>`, "Coming soon."), or null for a key the app does not know. */
export const reasonText = (key: string | null): string | null =>
  key && has(integrations.reason, key)
    ? t(`integrations.reason.${key as keyof typeof integrations.reason}`)
    : null;

/**
 * What a card says under its name (the mockup's second line): its note when it has one, else why it cannot be connected
 * yet, else the account and the last lead. A card that is not connected and can be does not say anything.
 */
export function cardLine(card: HubCard, ago: (iso: string) => string): string | null {
  const note = noteText(card.note);
  if (note) return note;
  if (!card.connectEnabled) return reasonText(card.reasonKey);
  const parts = [
    card.accountLabel,
    // Kept together with non-breaking spaces, so no "h" is left alone on a line.
    card.lastDataAt
      ? t('integrations.hub.lastLead', { time: ago(card.lastDataAt) }).replaceAll(' ', '\u00a0')
      : null,
  ].filter((p): p is string => Boolean(p));
  return parts.length > 0 ? parts.join(' · ') : null;
}

/** What a person can do with a card on the phone today: take it apart, when it is one of those and is not off. */
export function canDisconnect(card: Pick<HubCard, 'platform' | 'status'>): boolean {
  return (
    (DISCONNECTABLE as readonly string[]).includes(card.platform) && card.status !== 'not_connected'
  );
}

/**
 * A sign-in connector (Meta, Google, TikTok, LinkedIn, Snapchat) that broke or needs attention is signed in again: with
 * Reconnect here (M16 S2), or on the web where the app cannot (M23-33).
 */
export function reconnectOnWeb(
  card: Pick<HubCard, 'platform' | 'status' | 'connectEnabled'>,
): boolean {
  return (
    card.connectEnabled &&
    (DISCONNECTABLE as readonly string[]).includes(card.platform) &&
    (card.status === 'broken' || card.status === 'needs_attention')
  );
}

/** The last four digits of a number, for "Disconnect Sales line (0100)?". */
export const last4 = (phone: string): string => phone.replace(/\D/g, '').slice(-4);

/** The number's name in a sentence: its label, or the number when it has none. */
export const numberName = (n: Pick<WaNumber, 'label' | 'phoneE164'>): string =>
  n.label?.trim() ? n.label.trim() : n.phoneE164;

/** "38 chats, 1,204 messages, 96 files and 31 contacts" for the Delete sheet, with the right word for one. */
export function deleteSentence(c: {
  chats: number;
  messages: number;
  files: number;
  contacts: number;
}): string {
  const n = new Intl.NumberFormat('en');
  const part = (
    one: 'chatOne' | 'messageOne' | 'fileOne' | 'contactOne',
    other: 'chatOther' | 'messageOther' | 'fileOther' | 'contactOther',
    v: number,
  ) =>
    v === 1
      ? t(`integrations.whatsapp.delete.${one}`)
      : t(`integrations.whatsapp.delete.${other}`, { n: n.format(v) });
  return t('integrations.whatsapp.delete.body', {
    chats: part('chatOne', 'chatOther', c.chats),
    messages: part('messageOne', 'messageOther', c.messages),
    files: part('fileOne', 'fileOther', c.files),
    contacts: part('contactOne', 'contactOther', c.contacts),
  });
}

/** The connections list filters (staff): client project, connector and health, all optional. */
export type ConnectionFilter = {
  projectId: string | null;
  platform: HubPlatform | null;
  status: HealthState | null;
};
export const NO_CONNECTION_FILTER: ConnectionFilter = {
  projectId: null,
  platform: null,
  status: null,
};
export const connectionFilterCount = (f: ConnectionFilter): number =>
  (f.projectId ? 1 : 0) + (f.platform ? 1 : 0) + (f.status ? 1 : 0);
export function filterConnections<
  T extends { projectId: string; platform: HubPlatform; status: HealthState },
>(rows: readonly T[], f: ConnectionFilter): T[] {
  return rows.filter(
    (r) =>
      (!f.projectId || r.projectId === f.projectId) &&
      (!f.platform || r.platform === f.platform) &&
      (!f.status || r.status === f.status),
  );
}
