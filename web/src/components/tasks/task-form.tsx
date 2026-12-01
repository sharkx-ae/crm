'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';
import type { AssigneeChoice, Task } from '../../contracts/tasks.ts';
import { createTask, updateTask } from '../../lib/actions/tasks.ts';
import { useRouter } from '../../lib/i18n/navigation.ts';
import { Button } from '../ui/button.tsx';
import { Field } from '../ui/field.tsx';
import { Input } from '../ui/input.tsx';
import { Modal } from '../ui/modal.tsx';
import { Select } from '../ui/select.tsx';
import { useToast } from '../ui/toast.tsx';
import { useErrorToast } from '../ui/use-error-toast.ts';

/**
 * New task (from the Tasks list, or from a lead's drawer when `leadId` is set), or edit one when `task` is given
 * (mount it with a `key` so the fields start from that task). The due time is a wall-clock time in
 * the CLIENT's zone: the field sends exactly what was typed and the api turns it into the instant.
 */
export function TaskForm({
  open,
  onOpenChange,
  projectId,
  leadId,
  assignees,
  timezone,
  task,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectId: string;
  leadId?: string;
  assignees: readonly AssigneeChoice[];
  timezone: string;
  task?: Task;
  /** The saved task, as the server answered: the screen shows it at once. */
  onSaved?: (saved: Task, created: boolean) => void;
}) {
  const t = useTranslations('tasks.form');
  const tToast = useTranslations('tasks.toast');
  const fail = useErrorToast();
  const { toast } = useToast();
  const router = useRouter();
  const [title, setTitle] = useState(task?.title ?? '');
  const [assigneeId, setAssigneeId] = useState(task?.assigneeId ?? '');
  const [due, setDue] = useState(task?.due ?? '');
  const [busy, setBusy] = useState(false);

  const ready = title.trim().length > 0 && due !== '' && (task !== undefined || assigneeId !== '');

  const submit = async () => {
    if (!ready || busy) return;
    setBusy(true);
    // Edit sends only what changed; nothing changed just closes.
    const changed = task
      ? {
          ...(title.trim() !== task.title && { title: title.trim() }),
          ...(assigneeId !== '' && assigneeId !== task.assigneeId && { assigneeId }),
          ...(due !== task.due && { due }),
        }
      : null;
    if (task && changed && Object.keys(changed).length === 0) {
      setBusy(false);
      onOpenChange(false);
      return;
    }
    const res = task
      ? await updateTask({ projectId, id: task.id, ...changed })
      : await createTask({ projectId, leadId, title: title.trim(), assigneeId, due });
    setBusy(false);
    if (!res.ok) {
      if (res.error.details?.reason === 'assignee') {
        toast(tToast('assignee'), { tone: 'error' });
        return;
      }
      fail(res.error);
      return;
    }
    onSaved?.(res.data, !task);
    toast(tToast(task ? 'updated' : 'created'));
    if (!task) {
      setTitle('');
      setAssigneeId('');
      setDue('');
    }
    onOpenChange(false);
    router.refresh();
  };

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={task ? t('editTitle') : t('title')}
      description={leadId && !task ? t('forLead') : undefined}
      footer={
        <>
          <Button onClick={() => onOpenChange(false)}>{t('cancel')}</Button>
          <Button variant="primary" loading={busy} disabled={!ready} onClick={submit}>
            {busy ? t('saving') : task ? t('saveEdit') : t('save')}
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
