import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet } from 'react-native';
import { Screen } from '../../components/layout/screen.tsx';
import { ErrorState } from '../../components/states/error-state.tsx';
import { LoadingState } from '../../components/states/loading-state.tsx';
import { Notice } from '../../components/states/notice.tsx';
import { Button } from '../../components/ui/button.tsx';
import { Card } from '../../components/ui/card.tsx';
import { Icon } from '../../components/ui/icon.tsx';
import { Text } from '../../components/ui/text.tsx';
import { useToast } from '../../components/ui/toast.tsx';
import { taskStore, useStoredTask } from '../../lib/data/task-store.ts';
import { useResource } from '../../lib/data/use-resource.ts';
import { dueLabel } from '../../lib/format/due.ts';
import { t } from '../../lib/i18n/index.ts';
import { alertGone } from '../../lib/nav/alert-gone.ts';
import { onceAtATime } from '../../lib/nav/once.ts';
import { saveThen } from '../../lib/nav/save-then.ts';
import { useStillOpen } from '../../lib/nav/use-still-open.ts';
import { useOffline } from '../../lib/net/use-offline.ts';
import { RequireSession } from '../../lib/session/require-session.tsx';
import { useSession } from '../../lib/session/session-context.tsx';
import { MIN_TARGET, space } from '../../theme/theme.ts';

// One task (staff and the client's own users, R16). It reads the task from what the list loaded; opened without that (a restart), it loads the list.
function TaskScreen() {
  const { id, projectId } = useLocalSearchParams<{ id: string; projectId: string }>();
  const router = useRouter();
  const stillOpen = useStillOpen();
  const { api } = useSession();
  const toast = useToast();
  const offline = useOffline();
  const stored = useStoredTask(id);
  const fallback = useResource(`${projectId}|${id}|${stored ? 'have' : 'need'}`, async () => {
    if (stored) return null;
    const res = await api.tasks(projectId, 'all' as 'open');
    taskStore.load(res.tasks, res.timezone);
    return res;
  });
  const [busy, setBusy] = useState(false);
  const [once] = useState(onceAtATime);
  const [error, setError] = useState<string | null>(null);

  if (!stored) {
    if (fallback.status === 'error')
      return (
        <Screen edges={['bottom']}>
          <ErrorState error={fallback.error} onRetry={fallback.reload} />
        </Screen>
      );
    if (fallback.status === 'loading')
      return (
        <Screen edges={['bottom']}>
          <LoadingState rows={2} />
        </Screen>
      );
    return (
      <Screen edges={['bottom']}>
        <Notice icon="info" text={t('tasks.detail.gone')} />
      </Screen>
    );
  }
  const task = stored;
  const zone = taskStore.zone();
  const done = task.doneAt !== null;

  const finish = async () => {
    setBusy(true);
    setError(null);
    await saveThen({
      save: async () => {
        taskStore.put(await api.completeTask(projectId, task.id));
        toast(t('tasks.detail.saved'));
      },
      stillOpen,
      leave: () => router.back(),
      failed: t('tasks.detail.failed'),
      inSheet: setError,
      gone: alertGone(t('states.error.title')),
      end: () => setBusy(false),
    });
  };

  return (
    <Screen
      edges={['bottom']}
      footer={
        done ? undefined : (
          <>
            {offline ? (
              <Text tone="muted" style={styles.center}>
                {t('states.offline.actionDisabled')}
              </Text>
            ) : null}
            <Button
              variant="primary"
              label={t('tasks.detail.markDone')}
              loading={busy}
              disabled={offline}
              onPress={() => void once(finish)}
            />
          </>
        )
      }
    >
      <Text variant="section" accessibilityRole="header">
        {task.title}
      </Text>
      {error ? <Notice icon="alert" text={error} /> : null}
      <Card style={styles.card}>
        <Text variant="label" tone="muted">
          {t('tasks.detail.due')}
        </Text>
        <Text>{task.dueAt ? dueLabel(task.dueAt, zone) : t('tasks.groups.noDue')}</Text>
        {task.overdue && !done ? (
          <Text variant="label" tone="muted">
            {t('tasks.overdue')}
          </Text>
        ) : null}
        {done && task.doneAt ? (
          <Text tone="muted">
            {t('tasks.detail.doneAt', { time: dueLabel(task.doneAt, zone) })}
          </Text>
        ) : null}
      </Card>
      <Card style={styles.card}>
        <Text variant="label" tone="muted">
          {t('tasks.detail.lead')}
        </Text>
        {task.leadId ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={task.leadName ?? t('leads.detail.unnamed')}
            onPress={() =>
              router.push({
                pathname: '/lead/[id]',
                params: { id: task.leadId as string, projectId },
              })
            }
            style={styles.link}
          >
            <Text style={styles.flex} numberOfLines={1}>
              {task.leadName ?? t('leads.detail.unnamed')}
            </Text>
            <Icon name="forward" size={20} />
          </Pressable>
        ) : (
          <Text tone="muted">{t('tasks.detail.noLead')}</Text>
        )}
      </Card>
      <Card style={styles.card}>
        <Text variant="label" tone="muted">
          {t('tasks.detail.assignee')}
        </Text>
        <Text>{task.assigneeName ?? t('tasks.detail.unassigned')}</Text>
      </Card>
    </Screen>
  );
}

export default function Task() {
  return (
    <RequireSession>
      <TaskScreen />
    </RequireSession>
  );
}

const styles = StyleSheet.create({
  card: { gap: space[2] },
  link: { flexDirection: 'row', alignItems: 'center', gap: space[3], minHeight: MIN_TARGET },
  flex: { flex: 1 },
  center: { textAlign: 'center' },
});
