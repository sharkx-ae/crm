'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';
import type { AssigneeChoice } from '../../contracts/tasks.ts';
import { createTask } from '../../lib/actions/tasks.ts';
import { useRouter } from '../../lib/i18n/navigation.ts';
import { Button } from '../ui/button.tsx';
import { Field } from '../ui/field.tsx';
import { Input } from '../ui/input.tsx';
import { Modal } from '../ui/modal.tsx';
import { Select } from '../ui/select.tsx';
import { useToast } from '../ui/toast.tsx';
import { useErrorToast } from '../ui/use-error-toast.ts';

/**
 * New task (from the Tasks list, or from a lead's drawer when `leadId` is set). The due time is a wall-clock time in
 * the CLIENT's zone: the field sends exactly what was typed and the api turns it into the instant.
 */
export function TaskForm({
  open,
  onOpenChange,
  projectId,
  leadId,
  assignees,
  timezone,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectId: string;
  leadId?: string;
  assignees: readonly AssigneeChoice[];
  timezone: string;
}) {
  const t = useTranslations('tasks.form');
  const tToast = useTranslations('tasks.toast');
  const fail = useErrorToast();
  const { toast } = useToast();
  const router = useRouter();
  const [title, setTitle] = useState('');
  const [assigneeId, setAssigneeId] = useState('');
  const [due, setDue] = useState('');
  const [busy, setBusy] = useState(false);

  const ready = title.trim().length > 0 && assigneeId !== '' && due !== '';

  const submit = async () => {
    if (!ready || busy) return;
    setBusy(true);
    const res = await createTask({ projectId, leadId, title: title.trim(), assigneeId, due });
    setBusy(false);
    if (!res.ok) {
      if (res.error.details?.reason === 'assignee') {
        toast(tToast('assignee'), { tone: 'error' });
        return;
      }
      fail(res.error);
      return;
    }
    toast(tToast('created'));
    setTitle('');
    setAssigneeId('');
    setDue('');
    onOpenChange(false);
    router.refresh();
  };

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={t('title')}
      description={leadId ? t('forLead') : undefined}
      footer={
        <>
          <Button onClick={() => onOpenChange(false)}>{t('cancel')}</Button>
          <Button variant="primary" loading={busy} disabled={!ready} onClick={submit}>
            {busy ? t('saving') : t('save')}
          </Button>
        </>
      }
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <Field label={t('name')}>
          <Input
            value={title}
            maxLength={200}
            placeholder={t('namePlaceholder')}
            onChange={(e) => setTitle(e.target.value)}
          />
        </Field>
        <Field label={t('assignee')}>
          <Select
            value={assigneeId}
            onValueChange={setAssigneeId}
            placeholder={t('assigneePlaceholder')}
            options={assignees.map((a) => ({ value: a.id, label: a.name }))}
          />
        </Field>
        <Field label={t('due')} hint={t('dueHint', { zone: timezone })}>
          <Input type="datetime-local" value={due} onChange={(e) => setDue(e.target.value)} />
        </Field>
      </form>
    </Modal>
  );
}
