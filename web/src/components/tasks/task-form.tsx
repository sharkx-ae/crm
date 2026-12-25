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
  // A new task starts with the client's only user; with several it starts unassigned (R16). '' is nobody.
  const onlyUser = assignees.length === 1 ? (assignees[0]?.id ?? '') : '';
  const [picked, setPicked] = useState<string | null>(null);
  const assigneeId = picked ?? (task ? (task.assigneeId ?? '') : onlyUser);
  // Date and time are two fields (a single datetime field lets a year like 9999 through); together they are the
  // wall-clock "YYYY-MM-DDTHH:mm" the api expects.
  const [date, setDate] = useState(task?.due?.slice(0, 10) ?? '');
  const [time, setTime] = useState(task?.due?.slice(11, 16) ?? '');
  const [busy, setBusy] = useState(false);

  // Today in the client's zone, and five years on: a new task is due today or later, and never in year 9999.
  const today = new Date().toLocaleDateString('en-CA', { timeZone: timezone });
  const last = `${Number(today.slice(0, 4)) + 5}-12-31`;
  const dateOk =
    /^\d{4}-\d{2}-\d{2}$/.test(date) && date <= last && (task !== undefined || date >= today);
  const due = dateOk && /^\d{2}:\d{2}$/.test(time) ? `${date}T${time}` : '';

  const ready = title.trim().length > 0 && due !== '';

  // Someone who can no longer be chosen (a manager from before R16) stays listed while the task is still theirs.
  const former =
    task?.assigneeId && !assignees.some((a) => a.id === task.assigneeId)
      ? [{ value: task.assigneeId, label: task.assigneeName ?? '' }]
      : [];
  const options = [
    { value: '', label: t('unassigned') },
    ...former,
    ...assignees.map((a) => ({ value: a.id, label: a.name })),
  ];

  const submit = async () => {
    if (!ready || busy) return;
    setBusy(true);
    // Edit sends only what changed; nothing changed just closes.
    const changed = task
      ? {
          ...(title.trim() !== task.title && { title: title.trim() }),
          ...(assigneeId !== (task.assigneeId ?? '') && { assigneeId: assigneeId || null }),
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
      : await createTask({
          projectId,
          leadId,
          title: title.trim(),
          assigneeId: assigneeId || null,
          due,
        });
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
      setPicked(null);
      setDate('');
      setTime('');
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
          <Select value={assigneeId} onValueChange={setPicked} options={options} />
        </Field>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field
            label={t('dueDate')}
            error={date !== '' && !dateOk ? t('dueDateInvalid') : undefined}
          >
            <Input
              type="date"
              value={date}
              min={task ? undefined : today}
              max={last}
              onChange={(e) => {
                setDate(e.target.value);
                // A date with no time yet starts the working day.
                if (e.target.value && time === '') setTime('09:00');
              }}
            />
          </Field>
          <Field label={t('dueTime')}>
            <Input type="time" step={60} value={time} onChange={(e) => setTime(e.target.value)} />
          </Field>
        </div>
        <p className="-mt-2 text-label text-role-ink-muted">{t('dueHint', { zone: timezone })}</p>
      </form>
    </Modal>
  );
}
