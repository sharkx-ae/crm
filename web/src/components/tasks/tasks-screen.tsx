'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';
import type { TasksResponse } from '../../contracts/tasks.ts';
import type { TaskStatus } from '../../lib/data/tasks.ts';
import { useProjectFormat } from '../../lib/i18n/use-project-format.ts';
import { Link, usePathname, useRouter } from '../../lib/i18n/navigation.ts';
import { UserText } from '../ui/bidi.tsx';
import { Button } from '../ui/button.tsx';
import { Card } from '../ui/card.tsx';
import { Chip } from '../ui/chip.tsx';
import { EmptyState } from '../ui/empty-state.tsx';
import { PageActions } from '../ui/page-actions.tsx';
import { Table, Td, Th } from '../ui/table.tsx';
import { Tabs, TabsList, TabsPanel, TabsTrigger } from '../ui/tabs.tsx';
import { EditTask } from './task-edit-button.tsx';
import { TaskForm } from './task-form.tsx';
import { MarkDone } from './task-row-action.tsx';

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
  const [creating, setCreating] = useState(false);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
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
        {data.tasks.length === 0 ? (
          <EmptyState
            title={status === 'open' ? t('emptyOpen') : t('emptyDone')}
            body={status === 'open' ? t('emptyOpenBody') : undefined}
          />
        ) : (
          <Table aria-label={t('label')}>
            <thead>
              <tr>
                <Th>{t('col.task')}</Th>
                <Th>{t('col.lead')}</Th>
                <Th>{t('col.owner')}</Th>
                <Th>{t('col.due')}</Th>
                {status === 'open' ? <Th>{t('col.action')}</Th> : null}
              </tr>
            </thead>
            <tbody>
              {data.tasks.map((task) => (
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
                      <span className="text-sx-muted">{t('noLead')}</span>
                    )}
                  </Td>
                  <Td>
                    {task.assigneeName ? (
                      <UserText>{task.assigneeName}</UserText>
                    ) : (
                      <span className="text-sx-muted">{t('unassigned')}</span>
                    )}
                  </Td>
                  <Td>
                    {task.doneAt ? (
                      <span className="text-sx-muted">
                        {t('doneAt', { when: format.dateTime(task.doneAt) })}
                      </span>
                    ) : (
                      <span className="inline-flex flex-wrap items-center gap-2">
                        <span>{task.dueAt ? format.dateTime(task.dueAt) : t('noDue')}</span>
                        {task.overdue ? <Chip tone="bad">{t('overdue')}</Chip> : null}
                      </span>
                    )}
                  </Td>
                  {status === 'open' ? (
                    <Td>
                      <span className="inline-flex gap-2">
                        <MarkDone projectId={projectId} taskId={task.id} title={task.title} />
                        <EditTask
                          projectId={projectId}
                          task={task}
                          assignees={data.assignees}
                          timezone={data.timezone}
                        />
                      </span>
                    </Td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
      <p className="text-label text-sx-muted">{t('zone', { zone: data.timezone })}</p>

      <TaskForm
        open={creating}
        onOpenChange={setCreating}
        projectId={projectId}
        assignees={data.assignees}
        timezone={data.timezone}
      />
    </div>
  );
}
