'use client';

import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import type { ContactProfile } from '../../contracts/contacts.ts';
import { Link } from '../../lib/i18n/navigation.ts';
import { useProjectFormat } from '../../lib/i18n/use-project-format.ts';
import { LeadSource } from '../leads/lead-source.tsx';
import { StatusChip } from '../leads/leads-table.tsx';
import { Phone, UserText } from '../ui/bidi.tsx';
import { IconButton } from '../ui/button.tsx';
import { Icon } from '../ui/icons.tsx';

export type ProfileLead = ContactProfile['leads'][number];
export type Person = {
  id: string;
  name: string | null;
  phoneDisplay: string | null;
  email: string | null;
  leadCount: number;
};

/**
 * One person with everything about them in one place (R18): name, phone, email and each of their leads with its source
 * mark. A lead opens in Leads. Edit sits beside the name when the person has one lead, and on each lead when they have
 * several, so it is always clear which lead is edited. `editForm` replaces the lead it belongs to.
 */
export function PersonCard({
  person,
  leads,
  projectId,
  editingId,
  editForm,
  onEdit,
  onDelete,
}: {
  person: Person;
  leads: readonly ProfileLead[];
  projectId: string;
  /** The lead whose form is open anywhere in the drawer: only one at a time. */
  editingId: string | null;
  editForm: (lead: ProfileLead) => ReactNode;
  onEdit: (leadId: string) => void;
  onDelete: () => void;
}) {
  const t = useTranslations('contacts');
  const tLeads = useTranslations('leads');
  const format = useProjectFormat();
  const name = person.name ?? person.phoneDisplay ?? t('unnamed');
  const only = leads.length === 1 ? leads[0] : undefined;
  const hidden = person.leadCount - leads.length;

  const editButton = (lead: ProfileLead, label: string) => (
    <IconButton
      icon="edit"
      label={label}
      title={label}
      disabled={editingId !== null}
      onClick={() => onEdit(lead.id)}
      className="flex-none"
    />
  );

  return (
    <article
      aria-label={name}
      className="flex flex-col gap-2.5 rounded-card border border-role-line bg-role-hover p-3.5"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1">
          <h4 className="min-w-0 break-words font-heading text-section">
            {person.name || !person.phoneDisplay ? (
              <UserText>{name}</UserText>
            ) : (
              <Phone>{person.phoneDisplay}</Phone>
            )}
          </h4>
          {only ? editButton(only, t('drawer.editLead', { name })) : null}
        </div>
        <IconButton
          icon="trash"
          label={t('drawer.deletePerson', { name })}
          title={t('drawer.deletePerson', { name })}
          onClick={onDelete}
          className="flex-none"
        />
      </div>

      <dl className="m-0 flex flex-col gap-1.5">
        <Detail icon="phone" label={t('drawer.phone')}>
          {person.phoneDisplay ? <Phone>{person.phoneDisplay}</Phone> : '—'}
        </Detail>
        <Detail icon="mail" label={t('drawer.email')}>
          {person.email ? <bdi dir="ltr">{person.email}</bdi> : '—'}
        </Detail>
      </dl>

      <ul className="m-0 flex list-none flex-col gap-2 p-0">
        {leads.map((lead) => (
          <li key={lead.id}>
            {editingId === lead.id ? (
              editForm(lead)
            ) : (
              <div className="flex items-center gap-1">
                <Link
                  href={`/p/${projectId}/leads?lead=${lead.id}`}
                  className="flex min-w-0 flex-1 flex-col gap-1.5 rounded-field border border-role-line-strong bg-role-panel px-3 py-2.5 text-start text-role-ink no-underline hover:bg-role-page"
                >
                  <span className="flex flex-wrap items-center justify-between gap-2">
                    <LeadSource source={lead.source} answers={lead.answers} />
                    <StatusChip status={lead.status} />
                  </span>
                  {lead.campaign ? (
                    <span className="break-words">
                      <UserText>{lead.campaign}</UserText>
                    </span>
                  ) : null}
                  {lead.services ? (
                    <Extra label={tLeads('drawer.field.services')}>
                      <UserText>{lead.services}</UserText>
                    </Extra>
                  ) : null}
                  {lead.product ? (
                    <Extra label={tLeads('drawer.field.product')}>
                      <UserText>{lead.product}</UserText>
                    </Extra>
                  ) : null}
                  {lead.appointmentAt ? (
                    <Extra label={tLeads('drawer.field.appointment')}>
                      {format.dateTime(lead.appointmentAt)}
                    </Extra>
                  ) : null}
                  <span className="flex items-center justify-between gap-2 text-label text-role-ink-muted">
                    <span>{format.ago(lead.createdAt)}</span>
                    <span className="inline-flex items-center gap-1 text-role-link">
                      {t('drawer.openLead')}
                      <Icon name="arrow" size="sm" flip />
                    </span>
                  </span>
                </Link>
                {only
                  ? null
                  : editButton(
                      lead,
                      t('drawer.editLeadOf', { name, ago: format.ago(lead.createdAt) }),
                    )}
              </div>
            )}
          </li>
        ))}
      </ul>
      {hidden > 0 ? (
        <p className="text-label text-role-ink-muted">{t('drawer.olderLeads', { n: hidden })}</p>
      ) : null}
    </article>
  );
}

function Detail({
  icon,
  label,
  children,
}: {
  icon: 'phone' | 'mail';
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="flex items-center gap-2">
      <dt className="flex-none text-role-ink-muted">
        <Icon name={icon} size="sm" />
        <span className="sr-only">{label}</span>
      </dt>
      <dd className="m-0 min-w-0 break-all">{children}</dd>
    </div>
  );
}

const Extra = ({ label, children }: { label: string; children: ReactNode }) => (
  <span className="break-words text-label">
    <span className="text-role-ink-muted">{label}: </span>
    {children}
  </span>
);
