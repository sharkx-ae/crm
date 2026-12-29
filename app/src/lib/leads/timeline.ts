import type { LeadDetail } from '../../contracts/leads.ts';
import { t } from '../i18n/index.ts';
import { isSourceCode, sourceName } from './source.ts';

// The lead's activity in the web's own sentences (M10 S6), ported from web/src/components/leads/timeline.tsx: each kind
// has its sentence, and a kind this app does not know yet reads "Updated", so a new event from a later spec never breaks
// the screen. The words are in `leads.timeline`.
export type TimelineEvent = Extract<LeadDetail, { view: 'staff' }>['timeline'][number];

const str = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined);
const EDITED = [
  'name',
  'phone',
  'email',
  'campaign',
  'services',
  'product',
  'appointment',
] as const;
type Edited = (typeof EDITED)[number];
const STATUSES = ['new', 'mql', 'sql', 'not_qualified'] as const;
type Status = (typeof STATUSES)[number];

const isEdited = (f: unknown): f is Edited => (EDITED as readonly unknown[]).includes(f);
const isStatus = (s: string): s is Status => (STATUSES as readonly string[]).includes(s);

const actor = (e: TimelineEvent): string =>
  e.actorKind === 'client' && e.actorName
    ? t('leads.timeline.byClient', { name: e.actorName })
    : (e.actorName ?? t('leads.timeline.bySystem'));

const source = (e: TimelineEvent): string | null => {
  const s = str(e.data.source);
  return s && isSourceCode(s) ? sourceName(s) : null;
};

export function timelineLine(e: TimelineEvent): string {
  switch (e.kind) {
    case 'created': {
      const s = source(e);
      return s ? t('leads.timeline.created', { source: s }) : t('leads.timeline.other');
    }
    case 'marked_from_chat':
      return t('leads.timeline.marked_from_chat');
    case 'merged': {
      const s = source(e);
      return s ? t('leads.timeline.merged', { source: s }) : t('leads.timeline.other');
    }
    case 'assigned': {
      const name = str(e.data.ownerName);
      return name ? t('leads.timeline.assigned', { name }) : t('leads.timeline.unassigned');
    }
    case 'edited': {
      const fields = Array.isArray(e.data.fields) ? e.data.fields.filter(isEdited) : [];
      if (fields.length === 0) return t('leads.timeline.other');
      return t('leads.timeline.edited', {
        fields: fields.map((f) => t(`leads.timeline.field.${f}`)).join(', '),
        actor: actor(e),
      });
    }
    case 'stage_changed': {
      const to = str(e.data.toName);
      if (!to) return t('leads.timeline.other');
      const from = str(e.data.fromName);
      return from
        ? t('leads.timeline.stage_changed', { from, to, actor: actor(e) })
        : t('leads.timeline.stage_set', { stage: to, actor: actor(e) });
    }
    case 'status_changed': {
      const to = str(e.data.to);
      if (!to || !isStatus(to)) return t('leads.timeline.other');
      const reason = str(e.data.reason);
      const values = { to: t(`leads.status.${to}`), actor: actor(e) };
      return reason
        ? t('leads.timeline.status_changedReason', { ...values, reason })
        : t('leads.timeline.status_changed', values);
    }
    default:
      return t('leads.timeline.other');
  }
}
