'use client';

import { useTranslations } from 'next-intl';
import type { LeadDetail } from '../../contracts/leads.ts';
import { useProjectFormat } from '../../lib/i18n/use-project-format.ts';
import { UserText } from '../ui/bidi.tsx';

type Event = Extract<LeadDetail, { view: 'staff' }>['timeline'][number];

const str = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined);

/**
 * The lead's history, newest first (the api orders it). Each kind has its own sentence (D6); a kind this screen does
 * not know yet reads "Updated", so a new event from a later spec never breaks the drawer.
 */
export function Timeline({ events }: { events: readonly Event[] }) {
  const t = useTranslations('leads.timeline');
  const tSource = useTranslations('common.source');
  const tStatus = useTranslations('common.status');
  const format = useProjectFormat();

  const source = (e: Event) => {
    const s = str(e.data.source);
    return s && s in SOURCES ? tSource(s as keyof typeof SOURCES) : null;
  };
  const actor = (e: Event) =>
    e.actorKind === 'client' && e.actorName
      ? t('byClient', { name: e.actorName })
      : (e.actorName ?? t('bySystem'));

  const line = (e: Event): string => {
    switch (e.kind) {
      case 'created': {
        const s = source(e);
        return s ? t('created', { source: s }) : t('other');
      }
      case 'marked_from_chat':
        return t('marked_from_chat');
      case 'merged': {
        const s = source(e);
        return s ? t('merged', { source: s }) : t('other');
      }
      case 'assigned': {
        const name = str(e.data.ownerName);
        return name ? t('assigned', { name }) : t('unassigned');
      }
      case 'edited': {
        const fields = Array.isArray(e.data.fields)
          ? e.data.fields.filter(
              (f): f is keyof typeof EDITED => typeof f === 'string' && f in EDITED,
            )
          : [];
        if (fields.length === 0) return t('other');
        return t('edited', {
          fields: fields.map((f) => t(`field.${f}`)).join(', '),
          actor: actor(e),
        });
      }
      case 'stage_changed': {
        const to = str(e.data.toName);
        if (!to) return t('other');
        const from = str(e.data.fromName);
        return from
          ? t('stage_changed', { from, to, actor: actor(e) })
          : t('stage_set', { stage: to, actor: actor(e) });
      }
      case 'status_changed': {
        const to = str(e.data.to);
        if (!to || !(to in STATUSES)) return t('other');
        const reason = str(e.data.reason);
        const values = { to: tStatus(to as keyof typeof STATUSES), actor: actor(e) };
        return reason
          ? t('status_changedReason', { ...values, reason })
          : t('status_changed', values);
      }
      default:
        return t('other');
    }
  };

  return (
    <ol className="m-0 flex list-none flex-col p-0">
      {events.map((e) => (
        <li key={e.id} className="border-role-line border-b py-2.5 last:border-b-0">
          <p className="font-label">
            <UserText>{line(e)}</UserText>
          </p>
          <p className="text-label text-role-ink-muted">{format.ago(e.at)}</p>
        </li>
      ))}
    </ol>
  );
}

const SOURCES = {
  meta: 1,
  google: 1,
  youtube: 1,
  tiktok: 1,
  linkedin: 1,
  snapchat: 1,
  website: 1,
  whatsapp: 1,
  csv: 1,
} as const;
const EDITED = {
  name: 1,
  phone: 1,
  email: 1,
  campaign: 1,
  services: 1,
  product: 1,
  appointment: 1,
} as const;
const STATUSES = { new: 1, mql: 1, sql: 1, not_qualified: 1 } as const;
