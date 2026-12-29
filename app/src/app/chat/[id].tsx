import { Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, FlatList, Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { chatName } from '../../components/inbox/chat-row.tsx';
import { ChatTitle } from '../../components/inbox/chat-title.tsx';
import { Composer } from '../../components/inbox/composer.tsx';
import { DayPill } from '../../components/inbox/day-pill.tsx';
import { LeadBar } from '../../components/inbox/lead-bar.tsx';
import { MessageBubble } from '../../components/inbox/message-bubble.tsx';
import { contentColumn } from '../../components/layout/column.ts';
import { withSides } from '../../components/layout/screen.tsx';
import { EmptyState } from '../../components/states/empty-state.tsx';
import { ErrorState } from '../../components/states/error-state.tsx';
import { LoadingState } from '../../components/states/loading-state.tsx';
import { Button } from '../../components/ui/button.tsx';
import { Icon } from '../../components/ui/icon.tsx';
import type { InboxChat } from '../../contracts/inbox.ts';
import type { WaChatMessage } from '../../contracts/whatsapp.ts';
import { isSessionOver } from '../../lib/api/error.ts';
import { inboxStore } from '../../lib/data/inbox-store.ts';
import { useLeadVersion } from '../../lib/data/lead-store.ts';
import { useNumbers } from '../../lib/data/number-filter.ts';
import { useCursorList } from '../../lib/data/use-cursor-list.ts';
import { t } from '../../lib/i18n/index.ts';
import { composerBlock } from '../../lib/inbox/composer.ts';
import { numberName } from '../../lib/inbox/numbers.ts';
import { dayLabel, withDaySeparators } from '../../lib/inbox/thread-days.ts';
import { incomingCount, THREAD_POLL_MS } from '../../lib/inbox/thread-watch.ts';
import { onceAtATime, onceAtATimeFor } from '../../lib/nav/once.ts';
import { usePoll } from '../../lib/net/use-poll.ts';
import { useProject } from '../../lib/session/project-context.tsx';
import { RequireSession } from '../../lib/session/require-session.tsx';
import { useSession } from '../../lib/session/session-context.tsx';
import { MIN_TARGET, space } from '../../theme/theme.ts';
import { themed, useTheme } from '../../theme/theme-context.tsx';

type Row = WaChatMessage & { id: string };

// A chat: read, star, and reply with text (R8, decision 7b). Newest at the bottom: the list is inverted, so older messages
// load when the person scrolls up. Opening it stores the per-user "read up to" marker, as the web does.
function ChatScreen() {
  const { colors } = useTheme();
  const styles = useStyles();
  const { id, projectId } = useLocalSearchParams<{ id: string; projectId: string }>();
  const { api } = useSession();
  // Times and days follow the client project's zone, as the web does, not the phone's (M10 S3).
  const project = useProject();
  const timeZone =
    (project.status === 'ready'
      ? project.options.find((o) => o.id === projectId)?.timezone
      : null) ?? 'UTC';
  const numbers = useNumbers();
  const list = useCursorList<Row, InboxChat>(`${projectId}|${id}`, async (cursor) => {
    const res = await api.inboxThread(projectId, id, { before: cursor });
    return {
      rows: res.messages.map((m) => ({ ...m, id: m.id })),
      nextCursor: res.nextCursor,
      extra: res.chat,
    };
  });
  const { state } = list;

  // The newest page again, folded in: the ticks move on and a new message appears, and the older pages stay loaded.
  const { merge } = list;
  const catchUp = useCallback(async () => {
    try {
      const res = await api.inboxThread(projectId, id, {});
      merge(
        res.messages.map((m) => ({ ...m, id: m.id })),
        res.chat,
      );
    } catch {
      // the next look tries again; a failed look never disturbs what is on screen
    }
  }, [api, projectId, id, merge]);

  // The 24 h window closes by itself: look again every 30 s.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  // A reply the worker has not sent yet, or that is not delivered yet, changes by itself: ask again every 5 s while
  // one is waiting (at most 5 minutes), so the ticks follow without a manual refresh.
  const waiting = state.rows.some(
    (m) => m.origin === 'crm' && (m.status === 'pending' || m.status === 'sent'),
  );
  useEffect(() => {
    if (!waiting) return;
    const started = Date.now();
    const timer = setInterval(() => {
      if (Date.now() - started > 300_000) clearInterval(timer);
      else void catchUp();
    }, 5000);
    return () => clearInterval(timer);
  }, [waiting, catchUp]);

  // A message from the customer appears by itself, as on the web: look again every 10 s while this chat is in front and
  // the app is in the foreground (M23-22).
  usePoll(() => void catchUp(), THREAD_POLL_MS, state.status === 'ready');

  const [onceStar] = useState(onceAtATime);
  const [onceRetry] = useState(onceAtATimeFor);
  const retry = useCallback(
    async (messageId: string) => {
      try {
        await api.retryMessage(projectId, messageId);
      } catch (e) {
        if (isSessionOver(e)) return; // an answer of a session that is gone: nothing to tell the next person
        Alert.alert(t('inbox.thread.retryFailed'));
      }
      await catchUp();
    },
    [api, projectId, catchUp],
  );

  const retryOnce = useCallback(
    (messageId: string) => void onceRetry(messageId, () => retry(messageId)),
    [onceRetry, retry],
  );

  // R9: the star is per person. The server's answer is the truth: it is shown at once and put back if saving fails.
  const [starredNow, setStarredNow] = useState<boolean | null>(null);
  const starred = starredNow ?? state.extra?.starred ?? false;
  const toggleStar = useCallback(async () => {
    const next = !starred;
    setStarredNow(next);
    try {
      const res = await api.starChat(projectId, id, next);
      setStarredNow(res.starred);
      inboxStore.bump();
    } catch (e) {
      if (isSessionOver(e)) return;
      setStarredNow(!next);
      Alert.alert(t('inbox.starFailed'));
    }
  }, [api, projectId, id, starred]);

  // A lead's status was changed from this chat (the mark sheet) or the chat was just marked: look again, so the row
  // under the header shows the new status without a manual refresh (M10 S1).
  const leadVersion = useLeadVersion();
  const seenVersion = useRef(leadVersion);
  useEffect(() => {
    if (seenVersion.current === leadVersion) return;
    seenVersion.current = leadVersion;
    void catchUp();
  }, [leadVersion, catchUp]);

  // Mark as read once the thread has loaded, then let the Inbox tab and its badge ask again.
  const loaded = state.status === 'ready';
  // Also again when a new customer message arrives while the chat is open: it must not stay unread (M23-22).
  const incoming = incomingCount(state.rows);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `incoming` is the trigger on purpose
  useEffect(() => {
    if (!loaded) return;
    let live = true;
    api
      .markChatRead(projectId, id, new Date().toISOString())
      .then(() => live && inboxStore.bump())
      .catch(() => undefined); // reading must never fail because the marker could not be saved
    return () => {
      live = false;
    };
  }, [loaded, incoming, api, projectId, id]);

  const title = state.extra ? chatName(state.extra) : t('inbox.thread.title');
  const chat = state.extra;
  const toNumber = chat
    ? (() => {
        const n = numbers.find((x) => x.id === chat.numberId);
        return n ? numberName(n) : (chat.numberLabel ?? null);
      })()
    : null;
  const items = useMemo(
    () =>
      withDaySeparators(state.rows, timeZone, (iso) =>
        dayLabel(iso, timeZone, {
          today: t('inbox.thread.today'),
          yesterday: t('inbox.thread.yesterday'),
        }),
      ),
    [state.rows, timeZone],
  );
  return (
    <SafeAreaView edges={withSides(['bottom'])} style={styles.page}>
      <Stack.Screen
        options={{
          title,
          headerTitle: () =>
            chat ? (
              <ChatTitle
                name={title}
                phone={chat.contactName?.trim() ? chat.contactPhoneDisplay : null}
                toNumber={toNumber}
              />
            ) : null,
          headerRight: () =>
            state.extra ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={starred ? t('inbox.unstar') : t('inbox.star')}
                accessibilityState={{ selected: starred }}
                hitSlop={6}
                onPress={() => void onceStar(toggleStar)}
                style={styles.star}
              >
                <Icon
                  name="star"
                  size={24}
                  color={starred ? colors.accent : colors.ink}
                  filled={starred}
                />
              </Pressable>
            ) : null,
        }}
      />
      {state.extra ? (
        <LeadBar chat={state.extra} projectId={projectId} onChanged={catchUp} />
      ) : null}
      {state.status === 'loading' ? (
        <View style={[styles.pad, contentColumn]}>
          <LoadingState rows={3} />
        </View>
      ) : state.status === 'error' ? (
        <View style={[styles.pad, contentColumn]}>
          <ErrorState error={state.error} onRetry={list.retry} />
        </View>
      ) : (
        <FlatList
          inverted
          data={items}
          keyExtractor={(i) => i.id}
          renderItem={({ item }) =>
            item.kind === 'day' ? (
              <DayPill label={item.label} />
            ) : (
              <MessageBubble
                message={item.message}
                projectId={projectId}
                timeZone={timeZone}
                onRetry={retryOnce}
              />
            )
          }
          ItemSeparatorComponent={Gap}
          ListEmptyComponent={
            <View style={styles.flip}>
              <EmptyState icon="inbox" title={t('inbox.thread.empty')} body={t('common.appName')} />
            </View>
          }
          ListFooterComponent={
            state.rows.length < state.total || state.more !== 'idle' ? (
              <View style={styles.earlier}>
                <Button
                  label={
                    state.more === 'loading'
                      ? t('inbox.thread.loadingEarlier')
                      : t('inbox.thread.earlier')
                  }
                  loading={state.more === 'loading'}
                  onPress={state.more === 'error' ? list.retry : list.loadMore}
                />
              </View>
            ) : undefined
          }
          onEndReached={list.loadMore}
          onEndReachedThreshold={0.4}
          contentContainerStyle={[styles.content, contentColumn]}
        />
      )}
      {state.extra ? (
        <Composer
          projectId={projectId}
          chat={state.extra}
          name={title}
          block={composerBlock(state.extra, now)}
          onSent={catchUp}
        />
      ) : null}
    </SafeAreaView>
  );
}

const Gap = () => <View style={{ height: space[2] }} />;

export default function Chat() {
  return (
    <RequireSession>
      <ChatScreen />
    </RequireSession>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    page: { flex: 1, backgroundColor: colors.page },
    pad: { padding: space[4] },
    star: { width: MIN_TARGET, height: MIN_TARGET, alignItems: 'center', justifyContent: 'center' },
    content: { padding: space[4] },
    flip: { transform: [{ scaleY: -1 }] },
    earlier: { paddingVertical: space[4] },
  }),
);
