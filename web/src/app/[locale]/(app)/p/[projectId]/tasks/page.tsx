import { setRequestLocale } from 'next-intl/server';
import { TasksScreen } from '../../../../../../components/tasks/tasks-screen.tsx';
import { getTasks, type TaskStatus } from '../../../../../../lib/data/tasks.ts';
import { guardRoute } from '../../../../../../lib/nav/guard.ts';

// Tasks (F8b): staff only. A client user never reaches this page (guardRoute 404s). `?status=done` shows completed ones.
export default async function TasksPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string; projectId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { locale, projectId } = await params;
  setRequestLocale(locale);
  await guardRoute('tasks', projectId);
  const asked = (await searchParams).status;
  const status: TaskStatus = asked === 'done' ? 'done' : 'open';
  const data = await getTasks(projectId, status);
  return <TasksScreen projectId={projectId} data={data} status={status} />;
}
