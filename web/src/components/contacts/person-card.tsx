'use client';

import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import type { ContactProfile } from '../../contracts/contacts.ts';
import { Link } from '../../lib/i18n/navigation.ts';
import { useProjectFormat } from '../../lib/i18n/use-project-format.ts';
import { LeadSource } from '../leads/lead-source.tsx';
import { StatusChip } from '../leads/leads-table.tsx';
import { Avatar } from '../ui/avatar.tsx';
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

/** Edit and Delete stay in the background until they are pointed at. */
const QUIET = 'flex-none opacity-60 hover:opacity-100 focus-visible:opacity-100';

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
      className={QUIET}
    />
  );

  return (
    <article
      aria-label={name}
      className="flex flex-col gap-3 rounded-card border border-role-line bg-role-panel p-4"
    >
      <div className="flex items-start gap-3">
        <Avatar name={name} tone="soft" size="lg" />
        <div className="min-w-0 flex-1">
          {/* The negative margin keeps the 40px buttons from pushing the name away from the details under it. */}
          <div className="-my-1.5 flex min-w-0 items-center gap-0.5">
            <h4 className="min-w-0 break-words font-heading text-section leading-snug">
              {person.name || !person.phoneDisplay ? (
                <UserText>{name}</UserText>
              ) : (
                <Phone>{person.phoneDisplay}</Phone>
              )}
            </h4>
            {only ? editButton(only, t('drawer.editLead', { name })) : null}
          </div>
          <dl className="m-0 mt-1 flex flex-col gap-1 text-role-ink-muted">
            {person.phoneDisplay ? (
              <Detail icon="phone" label={t('drawer.phone')}>
                <Phone>{person.phoneDisplay}</Phone>
              </Detail>
            ) : null}
            {person.email ? (
              <Detail icon="mail" label={t('drawer.email')}>
                <bdi dir="ltr">{person.email}</bdi>
              </Detail>
            ) : null}
          </dl>
          {person.phoneDisplay || person.email ? null : (
            <p className="mt-1 text-role-ink-muted">{t('drawer.noReach')}</p>
          )}
        </div>
        <IconButton
          icon="trash"
          label={t('drawer.deletePerson', { name })}
          title={t('drawer.deletePerson', { name })}
          onClick={onDelete}
          className={QUIET}
        />
      </div>

      <ul className="m-0 flex list-none flex-col gap-2 p-0">
        {leads.map((lead) => (
          <li key={lead.id}>
            {editingId === lead.id ? (
              <div className="border-role-line border-t pt-4">{editForm(lead)}</div>
            ) : (
              <div className="flex items-center gap-1">
                <Link
                  href={`/p/${projectId}/leads?lead=${lead.id}`}
                  title={t('drawer.openLead')}
                  className="focus-ring group/lead flex min-w-0 flex-1 items-center gap-3 rounded-field bg-role-hover px-3 py-2.5 text-start text-role-ink no-underline transition-colors duration-150 hover:bg-role-raised"
                >
                  <span className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                      <LeadSource source={lead.source} answers={lead.answers} />
                      <span className="text-label text-role-ink-muted">
                        {format.ago(lead.createdAt)}
                      </span>
                    </span>
                    {lead.campaign ? (
                      <span className="break-words text-label text-role-ink-muted">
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
                  </span>
                  <StatusChip status={lead.status} />
                  <span className="sr-only">{t('drawer.openLead')}</span>
                  <Icon
                    name="arrow"
                    size="sm"
                    flip
                    className="flex-none text-role-ink-muted group-hover/lead:text-role-ink"
                  />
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
      <dt className="flex-none">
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
