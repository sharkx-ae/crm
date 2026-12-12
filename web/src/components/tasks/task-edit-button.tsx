'use client';

import dynamic from 'next/dynamic';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import type { AssigneeChoice, Task } from '../../contracts/tasks.ts';
import { Button } from '../ui/button.tsx';

const TaskForm = dynamic(() => import('./task-form.tsx').then((m) => m.TaskForm));

/** Opens the edit form for one open task (title, assignee, due time). */
export function EditTask({
  projectId,
  task,
  assignees,
  timezone,
  onSaved,
}: {
  projectId: string;
  task: Task;
  assignees: readonly AssigneeChoice[];
  timezone: string;
  onSaved?: (saved: Task, created: boolean) => void;
}) {
  const t = useTranslations('tasks.list');
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        size="sm"
        aria-label={t('editFor', { title: task.title })}
        onClick={() => setOpen(true)}
      >
        {t('edit')}
      </Button>
      {open ? (
        <TaskForm
          key={`${task.id}:${task.dueAt}:${task.title}`}
          open
          onOpenChange={setOpen}
          projectId={projectId}
          assignees={assignees}
          timezone={timezone}
          task={task}
          {...(onSaved ? { onSaved } : {})}
        />
      ) : null}
    </>
  );
}
