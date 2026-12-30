import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Screen } from '../components/layout/screen.tsx';
import { NumberColumn } from '../components/settings/number-column.tsx';
import { ErrorState } from '../components/states/error-state.tsx';
import { LoadingState } from '../components/states/loading-state.tsx';
import { Notice } from '../components/states/notice.tsx';
import { Button } from '../components/ui/button.tsx';
import { Chip } from '../components/ui/chip.tsx';
import { Text } from '../components/ui/text.tsx';
import { TextField } from '../components/ui/text-field.tsx';
import { useToast } from '../components/ui/toast.tsx';
import type { AssigneeChoice } from '../contracts/tasks.ts';
import { taskStore } from '../lib/data/task-store.ts';
import { useResource } from '../lib/data/use-resource.ts';
import { dayIn } from '../lib/format/day-range.ts';
import { t } from '../lib/i18n/index.ts';
import { daysInMonth, dayValue, monthText } from '../lib/leads/appointment.ts';
import { alertGone } from '../lib/nav/alert-gone.ts';
import { onceAtATime } from '../lib/nav/once.ts';
import { saveThen } from '../lib/nav/save-then.ts';
import { useLeaveGuard } from '../lib/nav/use-leave-guard.ts';
import { useStillOpen } from '../lib/nav/use-still-open.ts';
import { useOffline } from '../lib/net/use-offline.ts';
import { RequireSession } from '../lib/session/require-session.tsx';
import { useSession } from '../lib/session/session-context.tsx';
import { timeValue } from '../lib/settings/hours.ts';
import { space } from '../theme/theme.ts';

// A new task (staff and the client's own users, R16), on its own or for one lead. The same route as the web. The due
// time is a wall-clock time in the client project's zone; the api turns it into the instant.
function NewTaskForm({
  projectId,
  leadId,
  leadName,
  assignees,
  timezone,
}: {
  projectId: string;
  leadId?: string;
  leadName?: string;
  assignees: AssigneeChoice[];
  timezone: string;
}) {
  const router = useRouter();
  const stillOpen = useStillOpen();
  const { api } = useSession();
  const toast = useToast();
  const offline = useOffline();
  const [title, setTitle] = useState('');
  // It opens at tomorrow 09:00 in the client project's zone. A day before today cannot be saved, as on the web.
  const today = dayIn(timezone, new Date());
  const [start] = useState(() => {
    const tomorrow = dayIn(timezone, new Date(Date.now() + 24 * 60 * 60 * 1000));
    const [year = 2027, month = 1, day = 1] = tomorrow.split('-').map(Number);
    return { year, month, day };
  });
  const [date, setDate] = useState(start);
  const [time, setTime] = useState({ hour: 9, minute: 0 });
  const [first] = useState(() => (assignees.length === 1 ? (assignees[0]?.id ?? null) : null));
  const [assigneeId, setAssigneeId] = useState<string | null>(first);
  const [busy, setBusy] = useState(false);
  const [once] = useState(onceAtATime);
  const [error, setError] = useState<string | null>(null);
  const changed =
    title.trim() !== '' ||
    date !== start ||
    time.hour !== 9 ||
    time.minute !== 0 ||
    assigneeId !== first;
  const leave = useLeaveGuard(changed);
  // A day that this month does not have becomes its last one.
  const days = daysInMonth(date.year, date.month);
  const day = Math.min(date.day, days);
  const dueDay = dayValue(date.year, date.month, day);
  const past = dueDay < today;

  const save = async () => {
    setBusy(true);
    setError(null);
    await saveThen({
      save: async () => {
        taskStore.put(
          await api.createTask({
            projectId,
            ...(leadId ? { leadId } : {}),
            title: title.trim(),
            assigneeId,
            due: `${dueDay}T${timeValue(time.hour, time.minute)}`,
          }),
        );
        toast(t('tasks.new.saved'));
      },
      stillOpen,
      leave: () => {
        leave(); // saved: nothing left to ask about
        router.back();
      },
      failed: t('tasks.new.failed'),
      inSheet: setError,
      gone: alertGone(t('states.error.title')),
      end: () => setBusy(false),
    });
  };

  return (
    <Screen
      edges={['bottom']}
      footer={
        <>
          {offline ? <Notice icon="offline" text={t('common.offlineSave')} /> : null}
          {error ? <Notice icon="alert" text={error} /> : null}
          <Button
            variant="primary"
            label={busy ? t('tasks.new.saving') : t('tasks.new.save')}
            loading={busy}
            disabled={offline || past || title.trim() === ''}
            onPress={() => void once(save)}
          />
        </>
      }
    >
      {leadId ? (
        <Text tone="muted">
          {t('tasks.new.forLead', { name: leadName || t('leads.detail.unnamed') })}
        </Text>
      ) : null}
      <TextField
        label={t('tasks.new.name')}
        value={title}
        onChangeText={setTitle}
        maxLength={200}
        editable={!busy}
      />
      <View style={styles.group}>
        <Text variant="label" tone="muted">
          {t('tasks.new.due')}
        </Text>
        <View style={styles.wheels}>
          <NumberColumn
            label={t('leads.edit.day')}
            first={1}
            count={days}
            value={day}
            onChange={(next) => setDate((d) => ({ ...d, day: next }))}
          />
          <NumberColumn
            label={t('leads.edit.month')}
            first={1}
            count={12}
            format={monthText}
            value={date.month}
            onChange={(month) => setDate((d) => ({ ...d, month }))}
          />
          <NumberColumn
            label={t('leads.edit.year')}
            first={Number(today.slice(0, 4))}
            count={3}
            format={String}
            value={date.year}
            onChange={(year) => setDate((d) => ({ ...d, year }))}
          />
        </View>
        <View style={styles.wheels}>
          <NumberColumn
            label={t('leads.edit.hour')}
            count={24}
            value={time.hour}
            onChange={(hour) => setTime((x) => ({ ...x, hour }))}
          />
          <Text variant="section">:</Text>
          <NumberColumn
            label={t('leads.edit.minute')}
            count={60}
            value={time.minute}
            onChange={(minute) => setTime((x) => ({ ...x, minute }))}
          />
        </View>
        <Text tone="muted">{t('tasks.new.dueHint', { zone: timezone })}</Text>
        {past ? <Notice icon="alert" text={t('tasks.new.past')} /> : null}
      </View>
      <View style={styles.group}>
        <Text variant="label" tone="muted">
          {t('tasks.new.assignee')}
        </Text>
        <View style={styles.chips}>
          <Chip
            label={t('tasks.detail.unassigned')}
            selected={assigneeId === null}
            onPress={() => setAssigneeId(null)}
          />
          {assignees.map((a) => (
            <Chip
              key={a.id}
              label={a.name}
              selected={assigneeId === a.id}
              onPress={() => setAssigneeId(a.id)}
            />
          ))}
        </View>
      </View>
    </Screen>
  );
}

// The people who can be assigned and the zone come with the task list, so it is asked for first.
function NewTaskScreen() {
  const { projectId, leadId, leadName } = useLocalSearchParams<{
    projectId: string;
    leadId?: string;
    leadName?: string;
  }>();
  const { api } = useSession();
  const data = useResource(projectId, () => api.tasks(projectId, 'open'));
  if (data.status !== 'ready') {
    return (
      <Screen edges={['bottom']}>
        {data.status === 'error' ? (
          <ErrorState error={data.error} onRetry={data.reload} />
        ) : (
          <LoadingState rows={3} />
        )}
      </Screen>
    );
  }
  return (
    <NewTaskForm
      projectId={projectId}
      leadId={leadId}
      leadName={leadName}
      assignees={data.data.assignees}
      timezone={data.data.timezone}
    />
  );
}

export default function TaskNew() {
  return (
    <RequireSession>
      <NewTaskScreen />
    </RequireSession>
  );
}

const styles = StyleSheet.create({
  group: { gap: space[2] },
  wheels: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: space[2] },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
});
