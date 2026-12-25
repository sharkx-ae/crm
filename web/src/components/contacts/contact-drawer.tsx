'use client';

import { useTranslations } from 'next-intl';
import { type ReactNode, useState } from 'react';
import type { ContactProfile } from '../../contracts/contacts.ts';
import { ltrIsolate } from '../../lib/bidi.ts';
import { cx } from '../../lib/cx.ts';
import { Link } from '../../lib/i18n/navigation.ts';
import { useProjectFormat } from '../../lib/i18n/use-project-format.ts';
import { StatusChip } from '../leads/leads-table.tsx';
import { useProject } from '../shell/project-context.tsx';
import { Phone, UserText } from '../ui/bidi.tsx';
import { Button } from '../ui/button.tsx';
import { Drawer } from '../ui/drawer.tsx';
import { DeleteContactModal } from './delete-contact-modal.tsx';

function Section({
  title,
  first = false,
  children,
}: {
  title: string;
  first?: boolean;
  children: ReactNode;
}) {
  return (
    <section className={cx(!first && 'border-role-line border-t pt-6')}>
      <h3 className="mb-2.5 font-label text-body">{title}</h3>
      {children}
    </section>
  );
}

function Kv({ children }: { children: ReactNode }) {
  return (
    <dl className="m-0 grid grid-cols-[100px_minmax(0,1fr)] gap-x-3 gap-y-2 rail:grid-cols-[120px_minmax(0,1fr)]">
      {children}
    </dl>
  );
}

const Row = ({ label, children }: { label: string; children: ReactNode }) => (
  <>
    <dt className="text-role-ink-muted">
      <UserText>{label}</UserText>
    </dt>
    <dd className="m-0 min-w-0 break-words">{children}</dd>
  </>
);

/**
 * The contact drawer (mockup `openContact`) on `?contact=<id>`. Each lead opens that lead's drawer. Notes are
 * read-only; writing them arrives with F3c. For a B2B client's company (R16) it lists the people and shows everything they
 * share; deleting stays one person at a time.
 */
export function ContactDrawer({
  profile,
  projectId,
  onClose,
  onDeleted,
}: {
  profile: ContactProfile;
  projectId: string;
  onClose: () => void;
  /** The contact is gone: leave the profile and refresh the list. */
  onDeleted: () => void;
}) {
  const t = useTranslations('contacts');
  const tStatus = useTranslations('common.status');
  const tSource = useTranslations('common.source');
  const format = useProjectFormat();
  const project = useProject();
  const { contact, company } = profile;
  const nameOf = (who: { name: string | null; phoneDisplay: string | null }) =>
    who.name ?? who.phoneDisplay ?? t('unnamed');
  const name = nameOf(contact);
  // Who is about to be deleted: always one person, also from a company's profile.
  const [deleting, setDeleting] = useState<{ id: string; name: string } | null>(null);

  return (
    <Drawer
      open
      onOpenChange={(open) => !open && onClose()}
      title={
        company
          ? ltrIsolate(company.domain)
          : contact.name || !contact.phoneDisplay
            ? name
            : ltrIsolate(name)
      }
      subtitle={
        <p className="text-label text-role-ink-muted">
          {company ? t('drawer.companySubtitle') : t('drawer.subtitle')}
        </p>
      }
    >
      {company ? (
        <Section title={t('drawer.people', { n: company.people.length })} first>
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {company.people.map((person) => (
              <li
                key={person.id}
                className="flex items-center justify-between gap-3 rounded-btn bg-role-hover px-3 py-2"
              >
                <div className="min-w-0">
                  <p className="break-words font-heading">
                    {person.name || !person.phoneDisplay ? (
                      <UserText>{nameOf(person)}</UserText>
                    ) : (
                      <Phone>{person.phoneDisplay}</Phone>
                    )}
                  </p>
                  <p className="flex flex-wrap gap-x-2 break-all text-label text-role-ink-muted">
                    {person.email ? <bdi dir="ltr">{person.email}</bdi> : null}
                    {person.name && person.phoneDisplay ? (
                      <Phone>{person.phoneDisplay}</Phone>
                    ) : null}
                    <span>{t('drawer.personLeads', { n: person.leadCount })}</span>
                  </p>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  icon="trash"
                  aria-label={t('drawer.deletePerson', { name: nameOf(person) })}
                  title={t('drawer.deletePerson', { name: nameOf(person) })}
                  onClick={() => setDeleting({ id: person.id, name: nameOf(person) })}
                />
              </li>
            ))}
          </ul>
        </Section>
      ) : (
        <Section title={t('drawer.details')} first>
          <Kv>
            <Row label={t('drawer.phone')}>
              {contact.phoneDisplay ? <Phone>{contact.phoneDisplay}</Phone> : null}
            </Row>
            <Row label={t('drawer.email')}>
              {contact.email ? <UserText>{contact.email}</UserText> : null}
            </Row>
            <Row label={t('drawer.client')}>
              <UserText>{project.name}</UserText>
            </Row>
          </Kv>
        </Section>
      )}
      <Section title={t('drawer.leads', { n: profile.leads.length })}>
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {profile.leads.map((lead) => (
            <li key={lead.id}>
              <Link
                href={`/p/${projectId}/leads?lead=${lead.id}`}
                className="flex items-center justify-between gap-3 rounded-field border border-role-line-strong px-3 py-2 text-start no-underline hover:bg-role-page"
              >
                <span className="min-w-0">
                  <span className="block font-heading text-role-ink">
                    <UserText>
                      {company ? nameOf(lead) : (lead.campaign ?? t('drawer.noCampaign'))}
                    </UserText>
                  </span>
                  <span className="text-label text-role-ink-muted">
                    {t('drawer.leadMeta', {
                      source: tSource(lead.source),
                      ago: format.ago(lead.createdAt),
                    })}
                  </span>
                </span>
                <StatusChip status={lead.status} />
              </Link>
            </li>
          ))}
        </ul>
      </Section>
      <Section title={t('drawer.chats')}>
        {profile.chats.length === 0 ? (
          <p className="text-role-ink-muted">{t('drawer.noChats')}</p>
        ) : (
          <p className="text-role-ink-muted">
            {profile.chats
              .map((chat) =>
                t('drawer.messages', {
                  n: chat.messages,
                  number:
                    chat.numberLabel ??
                    (chat.phoneDisplay ? ltrIsolate(chat.phoneDisplay) : t('drawer.unknownNumber')),
                }),
              )
              .join(', ')}
          </p>
        )}
      </Section>
      <Section title={t('drawer.notes')}>
        {profile.notes.length === 0 ? (
          <p className="text-role-ink-muted">{t('drawer.noNotes')}</p>
        ) : (
          <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
            {profile.notes.map((note) => (
              <li key={note.id} className="text-role-ink-muted">
                <span className="font-heading text-role-ink">
                  <UserText>{note.authorName ?? t('drawer.someone')}</UserText>:
                </span>{' '}
                <UserText>{note.text}</UserText>
              </li>
            ))}
          </ul>
        )}
      </Section>
      <Section title={t('drawer.statusChanges')}>
        {profile.statusChanges.length === 0 ? (
          <p className="text-role-ink-muted">{t('drawer.noMarks')}</p>
        ) : (
          <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
            {profile.statusChanges.map((mark) => (
              <li key={`${mark.leadId}-${mark.at}`} className="text-role-ink-muted">
                {mark.reason
                  ? t('drawer.markReason', {
                      to: tStatus(mark.to),
                      reason: mark.reason,
                      name: mark.byName ?? t('drawer.someone'),
                    })
                  : t('drawer.mark', {
                      to: tStatus(mark.to),
                      name: mark.byName ?? t('drawer.someone'),
                    })}
                {' · '}
                {format.ago(mark.at)}
              </li>
            ))}
          </ul>
        )}
      </Section>
      {company ? null : (
        <Section title={t('drawer.danger')}>
          <Button variant="danger" size="sm" onClick={() => setDeleting({ id: contact.id, name })}>
            {t('drawer.delete')}
          </Button>
        </Section>
      )}
      {deleting ? (
        <DeleteContactModal
          open
          name={deleting.name}
          contactId={deleting.id}
          projectId={projectId}
          onClose={() => setDeleting(null)}
          onDeleted={onDeleted}
        />
      ) : null}
    </Drawer>
  );
}
