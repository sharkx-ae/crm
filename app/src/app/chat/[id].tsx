import { Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Alert, FlatList, Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { chatName } from '../../components/inbox/chat-row.tsx';
import { MessageBubble } from '../../components/inbox/message-bubble.tsx';
import { contentColumn } from '../../components/layout/column.ts';
import { withSides } from '../../components/layout/screen.tsx';
import { EmptyState } from '../../components/states/empty-state.tsx';
import { ErrorState } from '../../components/states/error-state.tsx';
import { LoadingState } from '../../components/states/loading-state.tsx';
import { Button } from '../../components/ui/button.tsx';
import { Icon } from '../../components/ui/icon.tsx';
import { Text } from '../../components/ui/text.tsx';
import type { InboxChat } from '../../contracts/inbox.ts';
import type { WaChatMessage } from '../../contracts/whatsapp.ts';
import { inboxStore } from '../../lib/data/inbox-store.ts';
import { useCursorList } from '../../lib/data/use-cursor-list.ts';
import { t } from '../../lib/i18n/index.ts';
import { RequireSession } from '../../lib/session/require-session.tsx';
import { useSession } from '../../lib/session/session-context.tsx';
import { colors, MIN_TARGET, space } from '../../theme/theme.ts';

type Row = WaChatMessage & { id: string };

// A chat, read only (SOW: the app never sends WhatsApp). Newest at the bottom: the list is inverted, so older messages
// load when the person scrolls up. Opening it stores the per-user "read up to" marker, as the web does.
function ChatScreen() {
  const { id, projectId } = useLocalSearchParams<{ id: string; projectId: string }>();
  const { api } = useSession();
  const list = useCursorList<Row, InboxChat>(`${projectId}|${id}`, async (cursor) => {
    const res = await api.inboxThread(projectId, id, { before: cursor });
    return {
      rows: res.messages.map((m) => ({ ...m, id: m.id })),
      nextCursor: res.nextCursor,
      extra: res.chat,
    };
  });
  const { state } = list;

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
    } catch {
      setStarredNow(!next);
      Alert.alert(t('inbox.starFailed'));
    }
  }, [api, projectId, id, starred]);

  // Mark as read once the thread has loaded, then let the Inbox tab and its badge ask again.
  const loaded = state.status === 'ready';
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
  }, [loaded, api, projectId, id]);

  const title = state.extra ? chatName(state.extra) : t('inbox.thread.title');
  return (
    <SafeAreaView edges={withSides(['bottom'])} style={styles.page}>
      <Stack.Screen
        options={{
          title,
          headerRight: () =>
            state.extra ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={starred ? t('inbox.unstar') : t('inbox.star')}
                accessibilityState={{ selected: starred }}
                hitSlop={6}
                onPress={toggleStar}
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
          data={state.rows}
          keyExtractor={(m) => m.id}
          renderItem={({ item }) => <MessageBubble message={item} projectId={projectId} />}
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
      <View style={styles.noteBar}>
        <View style={[styles.note, contentColumn]}>
          <Icon name="info" size={20} color={colors.inkMuted} />
          <Text tone="muted" style={styles.noteText}>
            {t('inbox.thread.readOnly')}
          </Text>
        </View>
      </View>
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

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.page },
  pad: { padding: space[4] },
  star: { width: MIN_TARGET, height: MIN_TARGET, alignItems: 'center', justifyContent: 'center' },
  content: { padding: space[4] },
  flip: { transform: [{ scaleY: -1 }] },
  earlier: { paddingVertical: space[4] },
  // The bar spans the window; its content sits in the same column as the messages above.
  noteBar: { borderTopWidth: 1, borderTopColor: colors.line, backgroundColor: colors.panel },
  note: { flexDirection: 'row', alignItems: 'center', gap: space[3], padding: space[4] },
  noteText: { flex: 1 },
});
