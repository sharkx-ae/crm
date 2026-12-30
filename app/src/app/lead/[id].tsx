import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Screen } from '../../components/layout/screen.tsx';
import { PersonBlock } from '../../components/leads/person-block.tsx';
import { SourceTag } from '../../components/leads/source-tag.tsx';
import { StatusLabel } from '../../components/leads/status-label.tsx';
import { LeadStageCard } from '../../components/pipeline/lead-stage-card.tsx';
import { ErrorState } from '../../components/states/error-state.tsx';
import { LoadingState } from '../../components/states/loading-state.tsx';
import { Notice } from '../../components/states/notice.tsx';
import { Button } from '../../components/ui/button.tsx';
import { Card } from '../../components/ui/card.tsx';
import { Fact } from '../../components/ui/fact.tsx';
import { Icon } from '../../components/ui/icon.tsx';
import { IconButton } from '../../components/ui/icon-button.tsx';
import { Text } from '../../components/ui/text.tsx';
import { useToast } from '../../components/ui/toast.tsx';
import type { LeadNote } from '../../contracts/leads.ts';
import type { Task } from '../../contracts/tasks.ts';
import { isSessionOver } from '../../lib/api/error.ts';
import { saveErrorMessage } from '../../lib/api/error-message.ts';
import {
  leadStore,
  useLeadDeleted,
  useNotesVersion,
  useStoredLead,
} from '../../lib/data/lead-store.ts';
import { taskStore, useTaskVersion } from '../../lib/data/task-store.ts';
import { useResource } from '../../lib/data/use-resource.ts';
import { dueLabel } from '../../lib/format/due.ts';
import { timeAgo } from '../../lib/format/time-ago.ts';
import { t } from '../../lib/i18n/index.ts';
import { appointmentLabel } from '../../lib/leads/appointment.ts';
import { timelineLine } from '../../lib/leads/timeline.ts';
import { once, onceAtATime } from '../../lib/nav/once.ts';
import { useStillOpen } from '../../lib/nav/use-still-open.ts';
import { useOffline } from '../../lib/net/use-offline.ts';
import { useProject } from '../../lib/session/project-context.tsx';
import { RequireSession } from '../../lib/session/require-session.tsx';
import { useSession } from '../../lib/session/session-context.tsx';
import { layout, MIN_TARGET } from '../../theme/theme.ts';
import { useTheme } from '../../theme/theme-context.tsx';

// The lead as a pushed screen (swipe back on iOS, system Back on Android). A client user gets the client allowlist
// (the api decides, not this screen); both see the owner and can change it (R16); staff also get notes and activity.
// Mark lead is the one primary button, pinned to the bottom half.
function LeadScreen() {
  const { id, projectId, from } = useLocalSearchParams<{
    id: string;
    projectId: string;
    from?: string;
  }>();
  const router = useRouter();
  const { api } = useSession();
  const offline = useOffline();
  const detail = useResource(`${id}|${projectId}`, () => api.lead(id, projectId));
  // A task added or finished elsewhere: the lead's own list asks again, quietly.
  const taskVersion = useTaskVersion();
  const seenTasks = useRef(taskVersion);
  const refreshLead = detail.refresh;
  useEffect(() => {
    if (seenTasks.current === taskVersion) return;
    seenTasks.current = taskVersion;
    void refreshLead();
  }, [taskVersion, refreshLead]);
  const stored = useStoredLead(id);

  useEffect(() => {
    if (detail.status === 'ready') leadStore.set(id, detail.data);
  }, [detail.status, detail.data, id]);

  // Deleted (M24 S8): the page closes as soon as it is in front, and shows nothing of the lead meanwhile.
  const deleted = useLeadDeleted(id);
  const [leaveOnce] = useState(once);
  // Deleted before this page was opened (a notification or a link): then it says why it closes again.
  const [openedGone] = useState(() => leadStore.isDeleted(id));
  const toast = useToast();
  useFocusEffect(
    useCallback(() => {
      if (!deleted) return;
      leaveOnce(() => {
        if (openedGone) toast(t('leads.toast.gone'), 'error');
        if (router.canGoBack()) router.back();
        else router.replace('/leads');
      });
    }, [deleted, openedGone, toast, router, leaveOnce]),
  );

  const data = deleted ? null : (stored ?? (detail.status === 'ready' ? detail.data : null));

  const footer =
    data && !offline ? (
      <Button
        variant="primary"
        label={data.lead.status === 'new' ? t('leads.detail.mark') : t('leads.detail.changeStatus')}
        onPress={() => router.push({ pathname: '/lead-mark', params: { id, projectId } })}
      />
    ) : data ? (
      <>
        <Text tone="muted" style={styles.center}>
          {t('leads.detail.offlineReason')}
        </Text>
        <Button
          variant="primary"
          label={t('leads.detail.mark')}
          disabled
          onPress={() => undefined}
        />
      </>
    ) : undefined;

  return (
    <Screen edges={['bottom']} footer={footer}>
      {/* Edit and Delete, staff only (M24 S8). */}
      <Stack.Screen
        options={{
          headerRight:
            data?.view === 'staff'
              ? () => (
                  <IconButton
                    icon="dots"
                    label={t('leads.row.actions', {
                      name: data.lead.name ?? t('leads.detail.unnamed'),
                    })}
                    onPress={() =>
                      router.push({ pathname: '/lead-actions', params: { id, projectId } })
                    }
                  />
                )
              : undefined,
        }}
      />
      {(detail.status === 'loading' && !data) || deleted ? <LoadingState rows={3} /> : null}
      {detail.status === 'error' && !data && !deleted ? (
        <ErrorState error={detail.error} onRetry={detail.reload} />
      ) : null}
      {data ? (
        <LeadBody data={data} id={id} projectId={projectId} fromPipeline={from === 'pipeline'} />
      ) : null}
    </Screen>
  );
}

function LeadBody({
  data,
  id,
  projectId,
  fromPipeline,
}: {
  data: NonNullable<ReturnType<typeof useStoredLead>>;
  id: string;
  projectId: string;
  /** Opened from the board: its stage is known, so it can be moved from here (M14 S3). */
  fromPipeline: boolean;
}) {
  const lead = data.lead;
  const answers = Object.entries(lead.answers).filter(([, v]) => v.trim() !== '');
  const { mqlDefinition, sqlDefinition } = data.qualification;
  const project = useProject();
  const timeZone =
    (project.status === 'ready'
      ? project.options.find((o) => o.id === projectId)?.timezone
      : null) ?? 'UTC';
  // R18: staff also see services, product and the appointment (in the client project's zone); empty ones are left out.
  const extras: { key: 'services' | 'product' | 'appointment'; value: string }[] = [];
  if (data.view === 'staff') {
    const staff = {
      services: data.lead.services,
      product: data.lead.product,
      appointment: appointmentLabel(data.lead.appointmentAt, timeZone),
    };
    for (const key of ['services', 'product', 'appointment'] as const) {
      const value = staff[key]?.trim();
      if (value) extras.push({ key, value });
    }
  }
  return (
    <>
      <View style={styles.titleBox}>
        <Text variant="section" accessibilityRole="header">
          {lead.name ?? t('leads.detail.unnamed')}
        </Text>
        <View style={styles.meta}>
          <SourceTag source={lead.source} answers={lead.answers} />
          <StatusLabel status={lead.status} />
        </View>
        <Text tone="muted">{t('leads.detail.received', { time: timeAgo(lead.createdAt) })}</Text>
        {lead.status === 'not_qualified' && lead.reason ? (
          <Text tone="muted">{lead.reason}</Text>
        ) : null}
      </View>

      {fromPipeline ? <LeadStageCard id={id} projectId={projectId} /> : null}

      <Card>
        <Text variant="label" tone="muted">
          {t('leads.detail.contact')}
        </Text>
        <PersonBlock
          seed={id}
          name={lead.name}
          phone={lead.phone}
          phoneLabel={lead.phoneDisplay}
          email={lead.email}
        />
        {/* Staff are told whether there were messages at all; a client user is not, so the button asks on the tap. */}
        {lead.phone && (data.view !== 'staff' || data.whatsappState !== 'none') ? (
          <OpenChat projectId={projectId} phone={lead.phone} />
        ) : null}
        {data.view === 'staff' ? (
          <Fact
            label={t('leads.detail.whatsapp')}
            value={t(`leads.whatsappState.${data.whatsappState}`)}
          />
        ) : null}
      </Card>

      {answers.length > 0 || lead.campaign || extras.length > 0 ? (
        <Card>
          {answers.length > 0 ? (
            <Text variant="label" tone="muted">
              {t('leads.detail.answers')}
            </Text>
          ) : null}
          {answers.map(([k, v]) => (
            <View key={k} style={styles.answer}>
              <Text variant="label">{k}</Text>
              <Text>{v}</Text>
            </View>
          ))}
          {lead.campaign ? (
            <View style={styles.answer}>
              <Text variant="label" tone="muted">
                {t('leads.detail.campaign')}
              </Text>
              <Text>{lead.campaign}</Text>
            </View>
          ) : null}
          {extras.map(({ key, value }) => (
            <View key={key} style={styles.answer}>
              <Text variant="label" tone="muted">
                {t(`leads.detail.${key}`)}
              </Text>
              <Text>{value}</Text>
            </View>
          ))}
        </Card>
      ) : null}

      {mqlDefinition || sqlDefinition ? (
        <Card>
          <Text variant="label" tone="muted">
            {t('leads.detail.meaning')}
          </Text>
          {mqlDefinition ? (
            <Text>
              <Text variant="bodyStrong">{t('leads.detail.mqlMeans')}: </Text>
              {mqlDefinition}
            </Text>
          ) : null}
          {sqlDefinition ? (
            <Text>
              <Text variant="bodyStrong">{t('leads.detail.sqlMeans')}: </Text>
              {sqlDefinition}
            </Text>
          ) : null}
        </Card>
      ) : null}

      <OwnerCard ownerName={lead.ownerName} id={id} projectId={projectId} />
      <LeadTasks tasks={data.tasks} projectId={projectId} leadId={id} leadName={lead.name} />
      {data.view === 'staff' ? <StaffPart data={data} id={id} projectId={projectId} /> : null}
    </>
  );
}

// Opens the WhatsApp chat with this person. The inbox is searched by the phone number only on the tap (it counts
// against the search limit), and the chat is matched by that number, so an older or Not qualified lead finds it too.
function OpenChat({ projectId, phone }: { projectId: string; phone: string }) {
  const router = useRouter();
  const { api } = useSession();
  const toast = useToast();
  const offline = useOffline();
  const stillOpen = useStillOpen();
  const [busy, setBusy] = useState(false);
  const [onlyOnce] = useState(onceAtATime);
  const open = async () => {
    setBusy(true);
    try {
      const { chats } = await api.inboxChats(projectId, { q: phone });
      if (!stillOpen()) return;
      const chat = chats.find((c) => c.contactPhone === phone);
      if (chat) {
        router.push({ pathname: '/chat/[id]', params: { id: chat.conversationId, projectId } });
      } else {
        toast(t('leads.detail.noChat'));
      }
    } catch (error) {
      if (!isSessionOver(error))
        toast(saveErrorMessage(error, t('leads.detail.chatFailed')), 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Button
      icon="inbox"
      label={t('leads.detail.openChat')}
      loading={busy}
      disabled={offline}
      onPress={() => void onlyOnce(open)}
    />
  );
}

// The lead's own tasks (R16: the client's own users see them too), with a button to add one; editing stays on the web.
// A task opens the existing task screen, which reads it from the task store.
function LeadTasks({
  tasks,
  projectId,
  leadId,
  leadName,
}: {
  tasks: Task[];
  projectId: string;
  leadId: string;
  leadName: string | null;
}) {
  const router = useRouter();
  const project = useProject();
  const timeZone =
    (project.status === 'ready'
      ? project.options.find((o) => o.id === projectId)?.timezone
      : null) ?? 'UTC';
  return (
    <Card>
      <Text variant="label" tone="muted">
        {t('leads.detail.tasks')}
      </Text>
      {tasks.length === 0 ? <Text tone="muted">{t('leads.detail.noTasks')}</Text> : null}
      {tasks.map((task) => (
        <Pressable
          key={task.id}
          accessibilityRole="button"
          accessibilityLabel={[
            task.title,
            task.doneAt ? t('leads.detail.taskDone') : null,
            task.dueAt ? dueLabel(task.dueAt, timeZone) : null,
            task.assigneeName,
          ]
            .filter(Boolean)
            .join('. ')}
          onPress={() => {
            taskStore.load([task], timeZone);
            router.push({ pathname: '/task/[id]', params: { id: task.id, projectId } });
          }}
          style={styles.task}
        >
          <Text>{task.title}</Text>
          <Text variant="label">
            {[
              task.doneAt ? t('leads.detail.taskDone') : null,
              task.dueAt ? dueLabel(task.dueAt, timeZone) : null,
              task.assigneeName,
            ]
              .filter(Boolean)
              .join(' · ')}
          </Text>
        </Pressable>
      ))}
      <Button
        label={t('tasks.new.add')}
        onPress={() =>
          router.push({
            pathname: '/task-new',
            params: { projectId, leadId, leadName: leadName ?? '' },
          })
        }
      />
    </Card>
  );
}

// The owner, for staff and for the client's own users (R16, M10 S7). Tapping it opens the assign sheet.
function OwnerCard({
  ownerName,
  id,
  projectId,
}: {
  ownerName: string | null;
  id: string;
  projectId: string;
}) {
  const { colors } = useTheme();
  const router = useRouter();
  const owner = ownerName ?? t('leads.unassigned');
  return (
    <Card>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${t('leads.detail.owner')}: ${owner}`}
        onPress={() => router.push({ pathname: '/lead-assign', params: { id, projectId } })}
        style={styles.ownerRow}
      >
        <View style={styles.flex}>
          <Fact label={t('leads.detail.owner')} value={owner} />
        </View>
        <Icon name="forward" size={20} color={colors.inkMuted} />
      </Pressable>
    </Card>
  );
}

function StaffPart({
  data,
  id,
  projectId,
}: {
  data: Extract<NonNullable<ReturnType<typeof useStoredLead>>, { view: 'staff' }>;
  id: string;
  projectId: string;
}) {
  const router = useRouter();
  const { api } = useSession();
  const noteVersion = useNotesVersion();
  const notes = useResource(`${id}|${projectId}|${noteVersion}`, () => api.notes(id, projectId));
  return (
    <>
      <Card>
        <Text variant="label" tone="muted">
          {t('leads.detail.notes')}
        </Text>
        {notes.status === 'error' ? (
          <>
            <Notice icon="alert" text={t('leads.detail.notesError')} />
            <Button label={t('common.retry')} onPress={notes.reload} />
          </>
        ) : null}
        {notes.status === 'ready' && notes.data.notes.length === 0 ? (
          <Text tone="muted">{t('leads.detail.noNotes')}</Text>
        ) : null}
        {notes.status === 'ready'
          ? notes.data.notes.map((n: LeadNote) => (
              <View key={n.id} style={styles.answer}>
                <Text>{n.text}</Text>
                <Text variant="label">
                  {[n.authorName, timeAgo(n.createdAt)].filter(Boolean).join(' · ')}
                </Text>
              </View>
            ))
          : null}
        <Button
          label={t('leads.detail.addNote')}
          onPress={() => router.push({ pathname: '/lead-note', params: { id, projectId } })}
        />
      </Card>

      {data.timeline.length > 0 ? (
        <Card>
          <Text variant="label" tone="muted">
            {t('leads.detail.activity')}
          </Text>
          {data.timeline.slice(0, 8).map((e) => (
            <View key={e.id} style={styles.answer}>
              <Text>{timelineLine(e)}</Text>
              <Text variant="label">
                {[e.actorName, timeAgo(e.at)].filter(Boolean).join(' · ')}
              </Text>
            </View>
          ))}
        </Card>
      ) : null}
    </>
  );
}

export default function LeadDetail() {
  return (
    <RequireSession>
      <LeadScreen />
    </RequireSession>
  );
}

const styles = StyleSheet.create({
  titleBox: { gap: layout.line },
  meta: { flexDirection: 'row', alignItems: 'center', gap: layout.icon, flexWrap: 'wrap' },
  answer: { gap: layout.line },
  task: { gap: layout.line, minHeight: MIN_TARGET, justifyContent: 'center' },
  ownerRow: { flexDirection: 'row', alignItems: 'center', gap: layout.icon, minHeight: MIN_TARGET },
  flex: { flex: 1 },
  center: { textAlign: 'center' },
});
