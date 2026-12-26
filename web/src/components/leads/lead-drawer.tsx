'use client';

import { useTranslations } from 'next-intl';
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import type { LeadDetail } from '../../contracts/leads.ts';
import { ltrIsolate } from '../../lib/bidi.ts';
import { cx } from '../../lib/cx.ts';
import { useProjectFormat } from '../../lib/i18n/use-project-format.ts';
import { useProject } from '../shell/project-context.tsx';
import { LeadTasks } from '../tasks/lead-tasks.tsx';
import { Phone, UserText } from '../ui/bidi.tsx';
import { Button, IconButton } from '../ui/button.tsx';
import { Chip } from '../ui/chip.tsx';
import { Drawer } from '../ui/drawer.tsx';
import { Modal } from '../ui/modal.tsx';
import type { DeleteTarget } from './delete-lead-modal.tsx';
import { LeadActionsMenu } from './lead-actions-menu.tsx';
import { LeadEditForm } from './lead-edit-form.tsx';
import { LeadNotes } from './lead-notes.tsx';
import { LeadSource } from './lead-source.tsx';
import { StatusChip } from './leads-table.tsx';
import { MarkControl } from './mark-control.tsx';
import { OwnerSelect } from './owner-select.tsx';
import { QuickName } from './quick-name.tsx';
import { usePauseRefresh } from './refresh-pause.tsx';
import { Timeline } from './timeline.tsx';

const WHATSAPP_TONE = { none: 'off', replied: 'ok', unreplied: 'warn' } as const;

function Section({
  title,
  first = false,
  action,
  children,
}: {
  title: string;
  first?: boolean;
  /** A control on the heading row, at the inline end (the Contact section's Edit). */
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className={cx(!first && 'border-role-line border-t pt-6')}>
      <div className="mb-2.5 flex items-center justify-between gap-3">
        <h3 className="font-label text-body">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

/** Label and value rows (mockup `kv`): 100px labels under 900px, 120px above. */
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
 * The lead drawer (mockup `openLead`), open while the address names a lead. Everyone: qualification, contact,
 * answers, owner and tasks (R16). Staff also: the WhatsApp state, notes and timeline (F4b §4.5).
 */
export function LeadDrawer({
  detail,
  projectId,
  editing = false,
  onEditingChange,
  onDelete,
  onClose,
}: {
  detail: LeadDetail;
  projectId: string;
  /** The edit form is open (staff only; the address says so). */
  editing?: boolean;
  onEditingChange?: (editing: boolean) => void;
  /** Ask to delete this lead: the screen shows the confirmation. */
  onDelete?: (target: DeleteTarget) => void;
  onClose: () => void;
}) {
  const t = useTranslations('leads');
  const tTasks = useTranslations('tasks');
  const format = useProjectFormat();
  const project = useProject();
  const { lead, qualification } = detail;
  const label = lead.name ?? lead.phoneDisplay ?? t('unnamed');
  const answers = Object.entries(lead.answers);
  const staff = detail.view === 'staff';
  const canEdit = staff && onEditingChange !== undefined;
  const isEditing = canEdit && editing;
  const tEdit = useTranslations('leads.edit');
  // What was typed and not saved: closing or leaving the form asks first.
  const [dirty, setDirty] = useState(false);
  const [asking, setAsking] = useState<'cancel' | 'close' | null>(null);
  usePauseRefresh(asking !== null);
  const onDirtyChange = useCallback((next: boolean) => setDirty(next), []);

  // The name alone, edited in the heading (R18 S4). Focus goes back to the pencil afterwards.
  const [naming, setNaming] = useState(false);
  const pencil = useRef<HTMLSpanElement>(null);
  const wasNaming = useRef(false);
  const isNaming = naming && canEdit && !isEditing;
  useEffect(() => {
    if (wasNaming.current && !isNaming) pencil.current?.querySelector('button')?.focus();
    wasNaming.current = isNaming;
  }, [isNaming]);

  const leaveEdit = () => {
    if (dirty) setAsking('cancel');
    else onEditingChange?.(false);
  };
  const close = () => {
    if (isEditing && dirty) setAsking('close');
    else onClose();
  };
  const discard = () => {
    const how = asking;
    setAsking(null);
    setDirty(false);
    if (how === 'close') onClose();
    else onEditingChange?.(false);
  };

  return (
    <Drawer
      open
      onOpenChange={(open) => !open && close()}
      // Esc leaves the edit form first; a second Esc closes the drawer.
      onEscapeKeyDown={(e) => {
        if (isNaming) {
          e.preventDefault();
          setNaming(false);
          return;
        }
        if (!isEditing) return;
        e.preventDefault();
        leaveEdit();
      }}
      actions={
        canEdit && onDelete ? (
          <LeadActionsMenu
            name={label}
            onEdit={() => {
              setNaming(false);
              onEditingChange?.(true);
            }}
            onDelete={() => onDelete({ id: lead.id, label })}
          />
        ) : null
      }
      title={lead.name || !lead.phoneDisplay ? label : ltrIsolate(label)}
      titleHidden={isNaming}
      titleExtra={
        isNaming && detail.view === 'staff' ? (
          <QuickName lead={detail.lead} onDone={() => setNaming(false)} />
        ) : canEdit && !isEditing ? (
          <span ref={pencil} className="-my-1.5 flex-none">
            <IconButton
              icon="edit"
              label={t('quickName.edit', { name: label })}
              title={t('quickName.edit', { name: label })}
              onClick={() => setNaming(true)}
              className="opacity-60 hover:opacity-100 focus-visible:opacity-100"
            />
          </span>
        ) : null
      }
      subtitle={
        <div className="mt-1.5 flex flex-wrap items-center gap-2">
          <StatusChip status={lead.status} />
          <span className="text-label text-role-ink-muted">
            <UserText>
              {t('drawer.received', { client: project.name, ago: format.ago(lead.createdAt) })}
            </UserText>
          </span>
        </div>
      }
    >
      <Section title={t('drawer.qualification')} first>
        <MarkControl
          size="lg"
          projectId={projectId}
          reasons={qualification.reasons}
          lead={{ id: lead.id, label, status: lead.status }}
        />
        {lead.status === 'not_qualified' && lead.reason ? (
          <p className="mt-2.5 text-label text-role-ink-muted">
            <UserText>{t('drawer.reason', { reason: lead.reason })}</UserText>
          </p>
        ) : null}
        <div className="mt-3.5 rounded-btn bg-role-hover px-4 py-3">
          <Kv>
            <Row label={t('drawer.mqlMeans')}>
              {qualification.mqlDefinition || (
                <span className="text-role-ink-muted">{t('drawer.noDefinition')}</span>
              )}
            </Row>
            <Row label={t('drawer.sqlMeans')}>
              {qualification.sqlDefinition || (
                <span className="text-role-ink-muted">{t('drawer.noDefinition')}</span>
              )}
            </Row>
          </Kv>
        </div>
      </Section>

      <Section
        title={t('drawer.contact')}
        action={
          canEdit && !isEditing ? (
            <Button
              size="sm"
              variant="ghost"
              icon="edit"
              onClick={() => {
                setNaming(false);
                onEditingChange?.(true);
              }}
            >
              {tEdit('button')}
            </Button>
          ) : null
        }
      >
        {isEditing && detail.view === 'staff' ? (
          <div className="mb-4">
            <LeadEditForm
              lead={detail.lead}
              projectId={projectId}
              onDone={() => onEditingChange?.(false)}
              onCancel={leaveEdit}
              onDirtyChange={onDirtyChange}
            />
          </div>
        ) : null}
        <Kv>
          {isEditing ? null : (
            <>
              <Row label={t('drawer.field.phone')}>
                {lead.phoneDisplay ? <Phone>{lead.phoneDisplay}</Phone> : '—'}
              </Row>
              <Row label={t('drawer.field.email')}>
                {lead.email ? <bdi dir="ltr">{lead.email}</bdi> : '—'}
              </Row>
            </>
          )}
          <Row label={t('drawer.field.source')}>
            <LeadSource source={lead.source} answers={lead.answers} />
          </Row>
          {isEditing ? null : (
            <Row label={t('drawer.field.campaign')}>
              {lead.campaign ? <UserText>{lead.campaign}</UserText> : '—'}
            </Row>
          )}
          {detail.view === 'staff' && !isEditing ? (
            <>
              <Row label={t('drawer.field.services')}>
                {detail.lead.services ? <UserText>{detail.lead.services}</UserText> : '—'}
              </Row>
              <Row label={t('drawer.field.product')}>
                {detail.lead.product ? <UserText>{detail.lead.product}</UserText> : '—'}
              </Row>
              <Row label={t('drawer.field.appointment')}>
                {format.dateTime(detail.lead.appointmentAt)}
              </Row>
            </>
          ) : null}
          {detail.view === 'staff' ? (
            <Row label={t('drawer.field.whatsapp')}>
              <Chip tone={WHATSAPP_TONE[detail.whatsappState]}>
                {t(`drawer.whatsapp.${detail.whatsappState}`)}
              </Chip>
            </Row>
          ) : null}
        </Kv>
      </Section>

      <Section title={t('drawer.answers')}>
        {answers.length ? (
          <Kv>
            {answers.map(([question, answer]) => (
              <Row key={question} label={question}>
                <UserText>{answer}</UserText>
              </Row>
            ))}
          </Kv>
        ) : (
          <p className="text-label text-role-ink-muted">{t('drawer.noAnswers')}</p>
        )}
      </Section>

      <Section title={t('drawer.owner')}>
        <OwnerSelect
          leadId={lead.id}
          projectId={projectId}
          ownerId={lead.ownerId}
          ownerName={lead.ownerName}
          owners={detail.owners}
        />
      </Section>
      {detail.view === 'staff' ? (
        <Section title={t('notes.title')}>
          <LeadNotes projectId={projectId} leadId={lead.id} />
        </Section>
      ) : null}
      <Section title={tTasks('drawer.title')}>
        <LeadTasks
          projectId={projectId}
          leadId={lead.id}
          tasks={detail.tasks}
          assignees={detail.assignees}
        />
      </Section>
      {detail.view === 'staff' ? (
        <Section title={t('drawer.timeline')}>
          <Timeline events={detail.timeline} />
        </Section>
      ) : null}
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
    </Drawer>
  );
}
