import { useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { ProjectChip } from '../../components/layout/project-chip.tsx';
import { ProjectGate } from '../../components/layout/project-screen.tsx';
import { Screen } from '../../components/layout/screen.tsx';
import { TabHeader } from '../../components/layout/tab-header.tsx';
import { EmptyState } from '../../components/states/empty-state.tsx';
import { ErrorState } from '../../components/states/error-state.tsx';
import { LoadingState } from '../../components/states/loading-state.tsx';
import { TaskRow } from '../../components/tasks/task-row.tsx';
import { Button } from '../../components/ui/button.tsx';
import { Chip } from '../../components/ui/chip.tsx';
import { Text } from '../../components/ui/text.tsx';
import { useToast } from '../../components/ui/toast.tsx';
import type { Task } from '../../contracts/tasks.ts';
import { isSessionOver } from '../../lib/api/error.ts';
import { saveErrorMessage } from '../../lib/api/error-message.ts';
import { taskStore, useTaskVersion } from '../../lib/data/task-store.ts';
import { useResource } from '../../lib/data/use-resource.ts';
import { type TaskGroup, taskGroup } from '../../lib/format/due.ts';
import { t } from '../../lib/i18n/index.ts';
import { onceAtATimeFor } from '../../lib/nav/once.ts';
import { useSession } from '../../lib/session/session-context.tsx';
import { space } from '../../theme/theme.ts';

const ORDER: TaskGroup[] = ['overdue', 'today', 'later', 'noDue'];

// Staff and, since R16, the client's own users (M10 S7). Tasks of one client project, grouped by when they are due in
// that client project's own calendar.
export default function TasksTab() {
  return (
    <ProjectGate title={t('shell.tabs.tasks')}>
      {({ projectId }) => <TasksBody projectId={projectId} />}
    </ProjectGate>
  );
}

function TasksBody({ projectId }: { projectId: string }) {
  const router = useRouter();
  const { api } = useSession();
  const toast = useToast();
  const [status, setStatus] = useState<'open' | 'done'>('open');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [once] = useState(onceAtATimeFor);
  const [refreshing, setRefreshing] = useState(false);
  const data = useResource(`${projectId}|${status}`, () => api.tasks(projectId, status));

  useEffect(() => {
    if (data.status === 'ready') taskStore.load(data.data.tasks, data.data.timezone);
  }, [data.status, data.data]);

  // A task finished on its detail screen: the list asks again when it comes back into view.
  const version = useTaskVersion();
  useEffect(() => {
    if (version > 0) void data.refresh();
  }, [version, data.refresh]);

  const zone = data.status === 'ready' ? data.data.timezone : 'UTC';
  const groups = useMemo(() => {
    if (data.status !== 'ready') return [];
    if (status === 'done') return [{ key: 'done' as const, items: data.data.tasks }];
    return ORDER.map((key) => ({
      key,
      items: data.data.tasks.filter((x) => taskGroup(x, zone) === key),
    })).filter((g) => g.items.length > 0);
  }, [data, status, zone]);

  const finish = useCallback(
    async (task: Task) => {
      setBusyId(task.id);
      try {
        const done = await api.completeTask(projectId, task.id);
        taskStore.put(done);
        toast(t('tasks.detail.saved'));
        await data.refresh();
      } catch (e) {
        if (isSessionOver(e)) return; // the session changed meanwhile: nothing to tell
        toast(saveErrorMessage(e, t('tasks.detail.failed')), 'error');
      } finally {
        setBusyId(null);
      }
    },
    [api, projectId, toast, data.refresh],
  );
  const finishOnce = useCallback(
    (task: Task) => void once(task.id, () => finish(task)),
    [once, finish],
  );
  const open = useCallback(
    (task: Task) => router.push({ pathname: '/task/[id]', params: { id: task.id, projectId } }),
    [router, projectId],
  );

  return (
    <Screen
      footer={
        <Button
          variant="primary"
          label={t('tasks.new.add')}
          onPress={() => router.push({ pathname: '/task-new', params: { projectId } })}
        />
      }
      header={
        <>
          <TabHeader title={t('shell.tabs.tasks')} />
          <ProjectChip />
        </>
      }
      refreshing={refreshing}
      onRefresh={async () => {
        setRefreshing(true);
        await data.refresh();
        setRefreshing(false);
      }}
    >
      <View style={styles.chips}>
        <Chip
          label={t('tasks.tabs.open')}
          selected={status === 'open'}
          onPress={() => setStatus('open')}
        />
        <Chip
          label={t('tasks.tabs.done')}
          selected={status === 'done'}
          onPress={() => setStatus('done')}
        />
      </View>
      {data.status === 'loading' ? <LoadingState rows={4} /> : null}
      {data.status === 'error' ? <ErrorState error={data.error} onRetry={data.reload} /> : null}
      {data.status === 'ready' && groups.length === 0 ? (
        <EmptyState
          icon="tasks"
          title={t(status === 'done' ? 'tasks.noDone.title' : 'tasks.empty.title')}
          body={t(status === 'done' ? 'tasks.noDone.body' : 'tasks.empty.body')}
        />
      ) : null}
      {groups.map((g) => (
        <View key={g.key} style={styles.group}>
          <Text variant="label" tone="muted">
            {t(`tasks.groups.${g.key}`)}
          </Text>
          {g.items.map((task) => (
            <TaskRow
              key={task.id}
              task={task}
              timeZone={zone}
              busy={busyId === task.id}
              onOpen={open}
              onDone={finishOnce}
            />
          ))}
        </View>
      ))}
    </Screen>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', gap: space[2] },
  group: { gap: space[1] },
});
