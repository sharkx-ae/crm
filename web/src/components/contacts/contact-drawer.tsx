'use client';

import { useTranslations } from 'next-intl';
import { type ReactNode, useCallback, useState } from 'react';
import type { ContactProfile } from '../../contracts/contacts.ts';
import { ltrIsolate } from '../../lib/bidi.ts';
import { cx } from '../../lib/cx.ts';
import { useProjectFormat } from '../../lib/i18n/use-project-format.ts';
import { LeadEditForm } from '../leads/lead-edit-form.tsx';
import { UserText } from '../ui/bidi.tsx';
import { Button } from '../ui/button.tsx';
import { Drawer } from '../ui/drawer.tsx';
import { Modal } from '../ui/modal.tsx';
import { DeleteContactModal } from './delete-contact-modal.tsx';
import { type Person, PersonCard } from './person-card.tsx';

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

/**
 * The contact drawer (mockup `openContact`) on `?contact=<id>`. One card per person holds their phone, email and
 * leads (R18); a lead opens that lead's drawer, or is edited here. Notes are read-only. For a B2B client's company (R16)
 * there is a card for everyone in it, and it shows everything they share; deleting stays one person at a time.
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
  const tEdit = useTranslations('leads.edit');
  const format = useProjectFormat();
  const { contact, company } = profile;
  const nameOf = (who: { name: string | null; phoneDisplay: string | null }) =>
    who.name ?? who.phoneDisplay ?? t('unnamed');
  const name = nameOf(contact);
  // Who is about to be deleted: always one person, also from a company's profile.
  const [deleting, setDeleting] = useState<{ id: string; name: string } | null>(null);
  // One lead is edited at a time; text typed and not saved is asked about before it is thrown away.
  const [editingId, setEditingId] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [asking, setAsking] = useState<'cancel' | 'close' | null>(null);
  const onDirtyChange = useCallback((next: boolean) => setDirty(next), []);
  const people: Person[] = company?.people ?? [{ ...contact, leadCount: profile.leads.length }];

  const leaveEdit = () => {
    if (dirty) setAsking('cancel');
    else setEditingId(null);
  };
  const close = () => {
    if (editingId && dirty) setAsking('close');
    else onClose();
  };
  const discard = () => {
    const how = asking;
    setAsking(null);
    setEditingId(null);
    if (how === 'close') onClose();
  };

  return (
    <Drawer
      open
      onOpenChange={(open) => !open && close()}
      // Esc leaves the edit form first; a second Esc closes the drawer.
      onEscapeKeyDown={(e) => {
        if (!editingId) return;
        e.preventDefault();
        leaveEdit();
      }}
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
      <Section
        title={
          company
            ? t('drawer.people', { n: people.length })
            : t('drawer.leads', { n: profile.leads.length })
        }
        first
      >
        <ul className="m-0 flex list-none flex-col gap-3 p-0">
          {people.map((person) => (
            <li key={person.id}>
              <PersonCard
                person={person}
                leads={profile.leads.filter((lead) => lead.contactId === person.id)}
                projectId={projectId}
                editingId={editingId}
                onEdit={setEditingId}
                onDelete={() => setDeleting({ id: person.id, name: nameOf(person) })}
                editForm={(lead) => (
                  <LeadEditForm
                    lead={lead}
                    projectId={projectId}
                    onDone={() => setEditingId(null)}
                    onCancel={leaveEdit}
                    onDirtyChange={onDirtyChange}
                  />
                )}
              />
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
      <Modal
        open={asking !== null}
        onOpenChange={(open) => !open && setAsking(null)}
        title={tEdit('discard.title')}
        footer={
          <>
            <Button onClick={() => setAsking(null)}>{tEdit('discard.keep')}</Button>
            <Button variant="danger" onClick={discard}>
              {tEdit('discard.confirm')}
            </Button>
          </>
        }
      >
        <p>{tEdit('discard.body')}</p>
      </Modal>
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
