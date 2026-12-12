'use client';

import dynamic from 'next/dynamic';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import type { Task, TasksResponse } from '../../contracts/tasks.ts';
import type { TaskStatus } from '../../lib/data/tasks.ts';
import { Link, usePathname, useRouter } from '../../lib/i18n/navigation.ts';
import { useProjectFormat } from '../../lib/i18n/use-project-format.ts';
import { useLocalTable } from '../../lib/use-local-table.ts';
import { UserText } from '../ui/bidi.tsx';
import { Button } from '../ui/button.tsx';
import { Card } from '../ui/card.tsx';
import { Chip } from '../ui/chip.tsx';
import { EmptyState } from '../ui/empty-state.tsx';
import { PageActions } from '../ui/page-actions.tsx';
import { Pagination } from '../ui/pagination.tsx';
import { SortTh, Table, Td, Th } from '../ui/table.tsx';
import { Tabs, TabsList, TabsPanel, TabsTrigger } from '../ui/tabs.tsx';
import { EditTask } from './task-edit-button.tsx';

const TaskForm = dynamic(() => import('./task-form.tsx').then((m) => m.TaskForm));

import { useTaskOverlay } from './task-overlay.ts';
import { MarkDone } from './task-row-action.tsx';

type SortKey = 'task' | 'lead' | 'owner' | 'date' | 'time';
// Dates sort by the instant, times by the wall clock of the client ("14:05"), the others by their text. A task with
// nothing to sort on goes last.
const sortValue = (task: Task, key: SortKey): string | number | null =>
  key === 'task'
    ? task.title
    : key === 'lead'
      ? task.leadName
      : key === 'owner'
        ? task.assigneeName
        : key === 'date'
          ? task.dueAt
          : (task.due?.slice(11) ?? null);

/** The Tasks list of one client (staff only): open or done, with owner and due date in the client's time zone. */
export function TasksScreen({
  projectId,
  data,
  status,
}: {
  projectId: string;
  data: TasksResponse;
  status: TaskStatus;
}) {
  const t = useTranslations('tasks.list');
  const format = useProjectFormat();
  const router = useRouter();
  const pathname = usePathname();
  const tUi = useTranslations('ui');
  const [creating, setCreating] = useState(false);
  const shown = useTaskOverlay(data.tasks, (task) =>
    status === 'open' ? !task.doneAt : !!task.doneAt,
  );
  const table = useLocalTable(shown.tasks, sortValue);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 rail:gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <Tabs
          value={status}
          onValueChange={(next) => router.replace(`${pathname}?status=${next}`)}
          className="min-w-0 flex-1"
        >
          <TabsList label={t('tabs')}>
            <TabsTrigger value="open">{t('open')}</TabsTrigger>
            <TabsTrigger value="done">{t('done')}</TabsTrigger>
          </TabsList>
          <TabsPanel value={status}>{null}</TabsPanel>
        </Tabs>
        <PageActions>
          <Button variant="primary" icon="plus" onClick={() => setCreating(true)}>
            {t('add')}
          </Button>
        </PageActions>
      </div>

      <Card flush fill>
        {shown.tasks.length === 0 ? (
          <EmptyState
            title={status === 'open' ? t('emptyOpen') : t('emptyDone')}
            body={status === 'open' ? t('emptyOpenBody') : undefined}
          />
        ) : (
          <>
            <Table aria-label={t('label')}>
              <thead>
                <tr>
                  {(
                    [
                      ['task', t('col.task')],
                      ['lead', t('col.lead')],
                      ['owner', t('col.owner')],
                      ['date', t('col.dueDate')],
                      ['time', t('col.dueTime')],
                    ] as const
                  ).map(([key, label]) => (
                    <SortTh
                      key={key}
                      sortKey={key}
                      active={table.sort.sort}
                      dir={table.sort.dir}
                      onSort={table.onSort}
                      label={tUi('sortBy', { column: label })}
                    >
                      {label}
                    </SortTh>
                  ))}
                  {status === 'done' ? <Th>{t('col.completed')}</Th> : null}
                  {status === 'open' ? <Th>{t('col.action')}</Th> : null}
                </tr>
              </thead>
              <tbody>
                {table.view.map((task) => (
                  <tr key={task.id}>
                    <Td strong>
                      <UserText>{task.title}</UserText>
                    </Td>
                    <Td>
                      {task.leadId ? (
                        <Link
                          href={`/p/${projectId}/leads?lead=${task.leadId}`}
                          className="underline-offset-2 hover:underline"
                        >
                          <UserText>{task.leadName ?? '—'}</UserText>
                        </Link>
                      ) : (
                        <span className="text-role-ink-muted">{t('noLead')}</span>
                      )}
                    </Td>
                    <Td>
                      {task.assigneeName ? (
                        <UserText>{task.assigneeName}</UserText>
                      ) : (
                        <span className="text-role-ink-muted">{t('unassigned')}</span>
                      )}
                    </Td>
                    <Td>
                      <span className="inline-flex flex-wrap items-center gap-2">
                        <span>{task.dueAt ? format.date(task.dueAt) : t('noDue')}</span>
                        {task.overdue ? <Chip tone="bad">{t('overdue')}</Chip> : null}
                      </span>
                    </Td>
                    <Td>
                      {task.dueAt ? (
                        format.time(task.dueAt)
                      ) : (
                        <span className="text-role-ink-muted">—</span>
                      )}
                    </Td>
                    {status === 'done' ? (
                      <Td>
                        <span className="text-role-ink-muted">
                          {task.doneAt ? format.dateTime(task.doneAt) : '—'}
                        </span>
                      </Td>
                    ) : null}
                    {status === 'open' ? (
                      <Td>
                        <span className="inline-flex gap-2">
                          <MarkDone
                            projectId={projectId}
                            taskId={task.id}
                            title={task.title}
                            onDone={shown.updated}
                          />
                          <EditTask
                            projectId={projectId}
                            task={task}
                            assignees={data.assignees}
                            timezone={data.timezone}
                            onSaved={(saved) => shown.updated(saved)}
                          />
                        </span>
                      </Td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </Table>
            <Pagination
              page={table.page}
              size={table.size}
              total={table.total}
              shown={table.view.length}
              onPageChange={table.onPageChange}
              onSizeChange={table.onSizeChange}
            />
          </>
        )}
      </Card>
      <p className="text-label text-role-ink-muted">{t('zone', { zone: data.timezone })}</p>

      <TaskForm
        open={creating}
        onOpenChange={setCreating}
        projectId={projectId}
        assignees={data.assignees}
        timezone={data.timezone}
        onSaved={(saved, created) => (created ? shown.created(saved) : shown.updated(saved))}
      />
    </div>
  );
}
