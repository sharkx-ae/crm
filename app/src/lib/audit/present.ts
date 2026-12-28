import type { IconName } from '../../components/ui/icon.tsx';
import { knownAuditActions, type PhoneAuditEntry } from '../../contracts/audit.ts';
import type { AuditFilters } from '../data/audit-store.ts';
import { dayIn } from '../format/day-range.ts';
import { t } from '../i18n/index.ts';

// What an audit entry reads as on the phone (M19 S3): the web's sentences (web/src/lib/audit-present.ts).
type Actor = Pick<PhoneAuditEntry, 'actorKind' | 'actorName' | 'projectName'>;

/** Staff: their name. A client user: "Client user (name, client)". The system: "System". */
export function actorLine(entry: Actor): string {
  if (entry.actorKind === 'system') return t('audit.actor.system');
  const name = entry.actorName?.trim() ?? '';
  if (!name) return t('audit.actor.unknown');
  const client = entry.projectName?.trim() ?? '';
  if (entry.actorKind === 'client' && client) return t('audit.actor.clientUser', { name, client });
  return name;
}

/** Who, and for which client project; a client user's line already names it. */
export function whoLine(entry: Actor): string {
  const who = actorLine(entry);
  const named = entry.actorKind === 'client' && who !== entry.actorName?.trim();
  const project = entry.projectName?.trim();
  return !project || (named && who !== t('audit.actor.unknown')) ? who : `${who} · ${project}`;
}

const LABELLED = new Set<string>(knownAuditActions);

/**
 * The sentence, or a readable form of the code ("Invoice sent") for an action this build has no sentence for (M19 S3).
 * An installed app is often older than the api, so this happens here more than on the web, which shows the raw code.
 */
export function actionText(action: string): string {
  if (!LABELLED.has(action)) {
    const words = action.replace(/[._]+/g, ' ').trim();
    return words.charAt(0).toUpperCase() + words.slice(1);
  }
  return t(`audit.actions.${action}` as Parameters<typeof t>[0]);
}

const BY_ACTION: Record<string, IconName> = {
  'lead.exported': 'share',
  'integration.health_changed': 'pulse',
  'wa_number.health_changed': 'pulse',
};
const BY_NOUN: Record<string, IconName> = {
  auth: 'lock',
  user: 'leads',
  project: 'briefcase',
  lead: 'zap',
  contact: 'contact',
  form: 'globe',
  integration: 'plug',
  csv: 'upload',
  stage: 'board',
  notification: 'bell',
  wa_number: 'inbox',
  wa_chat: 'inbox',
  whatsapp: 'inbox',
  task: 'tasks',
  qualification: 'check',
  conversion: 'zap',
  automation: 'gear',
  ticket: 'help',
};

export const actionIcon = (action: string): IconName =>
  BY_ACTION[action] ?? BY_NOUN[action.split('.')[0] ?? ''] ?? 'info';

/** "14:05" in the zone named above the list. */
export function timeIn(timeZone: string, iso: string): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(new Date(iso));
}

/** The calendar day before, on the calendar: 24 hours back is the wrong day around a clock change. */
function dayBefore(day: string): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
}

function dayHeading(timeZone: string, iso: string, now: Date): string {
  const day = dayIn(timeZone, new Date(iso));
  const today = dayIn(timeZone, now);
  if (day === today) return t('audit.today');
  if (day === dayBefore(today)) return t('audit.yesterday');
  return new Intl.DateTimeFormat('en-GB', {
    timeZone,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(new Date(iso));
}

export type AuditItem =
  | { id: string; day: string }
  | { id: string; entry: PhoneAuditEntry; time: string };

/** The entries, newest first, with a heading before the first of each day. */
export function auditItems(
  entries: readonly PhoneAuditEntry[],
  timeZone: string,
  now: Date = new Date(),
): AuditItem[] {
  const items: AuditItem[] = [];
  let last = '';
  for (const entry of entries) {
    const day = dayHeading(timeZone, entry.at, now);
    if (day !== last) items.push({ id: `day:${day}`, day });
    last = day;
    items.push({ id: entry.id, entry, time: timeIn(timeZone, entry.at) });
  }
  return items;
}

type Person = { id: string; name: string };

/** The signed-in person, the managers and the client users of the chosen client project, each once (as on the web). */
export function peopleList(...groups: (readonly Person[])[]): Person[] {
  const seen = new Map<string, Person>();
  for (const { id, name } of groups.flat()) if (!seen.has(id)) seen.set(id, { id, name });
  return [...seen.values()];
}

type Option = { value: string; label: string };

/** A filter that is set always has a name in its field, also when its person or client project is not listed (any more). */
export function withCurrent(options: Option[], value: string | undefined, label: string): Option[] {
  if (!value || options.some((o) => o.value === value)) return options;
  return [...options, { value, label }];
}

export const filterCount = (f: AuditFilters | null): number =>
  f ? Object.values(f).filter(Boolean).length : 0;
