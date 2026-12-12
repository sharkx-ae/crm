'use client';

import dynamic from 'next/dynamic';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import type { AssigneeChoice, Task } from '../../contracts/tasks.ts';
import { useProjectFormat } from '../../lib/i18n/use-project-format.ts';
import { usePauseRefresh } from '../leads/refresh-pause.tsx';
import { useProject } from '../shell/project-context.tsx';
import { UserText } from '../ui/bidi.tsx';
import { Button } from '../ui/button.tsx';
import { Chip } from '../ui/chip.tsx';
import { EditTask } from './task-edit-button.tsx';

const TaskForm = dynamic(() => import('./task-form.tsx').then((m) => m.TaskForm));

import { useTaskOverlay } from './task-overlay.ts';
import { DoneBadge, MarkDone } from './task-row-action.tsx';

/** The lead drawer's Tasks section (staff only: the client shape of the lead has no tasks at all). */
export function LeadTasks({
  projectId,
  leadId,
  tasks,
  assignees,
}: {
  projectId: string;
  leadId: string;
  tasks: readonly Task[];
  assignees: readonly AssigneeChoice[];
}) {
  const t = useTranslations('tasks');
  const format = useProjectFormat();
  const { timezone } = useProject();
  const [creating, setCreating] = useState(false);
  const [working, setWorking] = useState(false);
  usePauseRefresh(creating || working);
  const shown = useTaskOverlay(tasks);

  return (
    <div className="flex flex-col gap-3">
      {shown.tasks.length === 0 ? (
        <p className="text-label text-role-ink-muted">{t('drawer.none')}</p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {shown.tasks.map((task) => (
            <li
              key={task.id}
              className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-btn bg-role-hover px-3 py-2"
            >
              <div className="min-w-0 flex-1">
                <p className={task.doneAt ? 'text-role-ink-muted line-through' : 'font-label'}>
                  <UserText>{task.title}</UserText>
                </p>
                <p className="flex flex-wrap items-center gap-2 text-label text-role-ink-muted">
                  <span>
                    {task.doneAt
                      ? t('list.doneAt', { when: format.dateTime(task.doneAt) })
                      : task.dueAt
                        ? format.dateTime(task.dueAt)
                        : t('list.noDue')}
                  </span>
                  <span>·</span>
                  {task.assigneeName ? (
                    <UserText>{task.assigneeName}</UserText>
                  ) : (
                    <span>{t('list.unassigned')}</span>
                  )}
                  {task.overdue ? <Chip tone="bad">{t('list.overdue')}</Chip> : null}
                </p>
              </div>
              {task.doneAt ? (
                <DoneBadge />
              ) : (
                <span className="inline-flex gap-2">
                  <MarkDone
                    projectId={projectId}
                    taskId={task.id}
                    title={task.title}
                    onBusy={setWorking}
                    onDone={shown.updated}
                  />
                  <EditTask
                    projectId={projectId}
                    task={task}
                    assignees={assignees}
                    timezone={timezone}
                    onSaved={(saved) => shown.updated(saved)}
                  />
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      <div>
        <Button size="sm" icon="plus" onClick={() => setCreating(true)}>
          {t('drawer.add')}
        </Button>
      </div>
      <TaskForm
        open={creating}
        onOpenChange={setCreating}
        projectId={projectId}
        leadId={leadId}
        assignees={assignees}
        timezone={timezone}
        onSaved={(saved, created) => (created ? shown.created(saved) : shown.updated(saved))}
      />
    </div>
  );
}
