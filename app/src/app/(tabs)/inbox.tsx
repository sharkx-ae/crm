import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ChatRow } from '../../components/inbox/chat-row.tsx';
import { contentColumn } from '../../components/layout/column.ts';
import { ProjectChip } from '../../components/layout/project-chip.tsx';
import { ProjectGate } from '../../components/layout/project-screen.tsx';
import { withSides } from '../../components/layout/screen.tsx';
import { TabHeader } from '../../components/layout/tab-header.tsx';
import { EmptyState } from '../../components/states/empty-state.tsx';
import { ErrorState } from '../../components/states/error-state.tsx';
import { LoadingState } from '../../components/states/loading-state.tsx';
import { Button } from '../../components/ui/button.tsx';
import { Chip } from '../../components/ui/chip.tsx';
import { SearchField } from '../../components/ui/search-field.tsx';
import { Text } from '../../components/ui/text.tsx';
import type { InboxChat, InboxTab as Tab } from '../../contracts/inbox.ts';
import { inboxStore, useInboxVersion } from '../../lib/data/inbox-store.ts';
import { useCursorList } from '../../lib/data/use-cursor-list.ts';
import { t } from '../../lib/i18n/index.ts';
import { useSession } from '../../lib/session/session-context.tsx';
import { colors, space } from '../../theme/theme.ts';

type Row = InboxChat & { id: string };

// R9: the same four tabs as the web, in the web's order.
const TABS: Tab[] = ['unread', 'all', 'recent', 'starred'];
const EMPTY = {
  all: 'empty',
  unread: 'noUnread',
  recent: 'noRecent',
  starred: 'noStarred',
} as const satisfies Record<Tab, string>;

export default function InboxTab() {
  return (
    <ProjectGate title={t('shell.tabs.inbox')}>
      {({ projectId }) => <InboxList projectId={projectId} />}
    </ProjectGate>
  );
}

function InboxList({ projectId }: { projectId: string }) {
  const router = useRouter();
  const { api } = useSession();
  const [tab, setTab] = useState<Tab>('all');
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');

  // The api searches from two characters; the box follows 400 ms after the last key.
  useEffect(() => {
    const id = setTimeout(() => setQ(search.trim().length >= 2 ? search.trim() : ''), 400);
    return () => clearTimeout(id);
  }, [search]);

  const list = useCursorList<Row, null>(`${projectId}|${tab}|${q}`, async (cursor) => {
    const res = await api.inboxChats(projectId, { tab, q: q || undefined, cursor });
    return {
      rows: res.chats.map((c) => ({ ...c, id: c.conversationId })),
      nextCursor: res.nextCursor,
      extra: null,
    };
  });
  const { state } = list;

  // Back from a chat that was read: ask again, quietly, and let the tab badge do the same.
  const version = useInboxVersion();
  const seen = useRef(version);
  useFocusEffect(
    useCallback(() => {
      if (seen.current !== version) {
        seen.current = version;
        void list.refresh();
      }
    }, [version, list.refresh]),
  );

  const open = useCallback(
    (chat: InboxChat) =>
      router.push({ pathname: '/chat/[id]', params: { id: chat.conversationId, projectId } }),
    [router, projectId],
  );
  const header = useMemo(
    () => (
      <View style={styles.header}>
        <TabHeader title={t('shell.tabs.inbox')} />
        <ProjectChip />
        <SearchField value={search} onChangeText={setSearch} placeholder={t('inbox.search')} />
        <View style={styles.chips}>
          {TABS.map((id) => (
            <Chip
              key={id}
              label={t(`inbox.tabs.${id}`)}
              selected={tab === id}
              onPress={() => setTab(id)}
            />
          ))}
        </View>
      </View>
    ),
    [search, tab],
  );

  let empty: React.ReactNode = null;
  if (state.status === 'loading') empty = <LoadingState rows={5} />;
  else if (state.status === 'error')
    empty = <ErrorState error={state.error} onRetry={list.retry} />;
  else if (state.rows.length === 0) {
    const key = q ? 'noResults' : EMPTY[tab];
    empty = (
      <EmptyState icon="inbox" title={t(`inbox.${key}.title`)} body={t(`inbox.${key}.body`)} />
    );
  }

  return (
    <SafeAreaView edges={withSides(['top'])} style={styles.page}>
      <FlatList
        data={state.rows}
        keyExtractor={(row) => row.id}
        renderItem={({ item }) => <ChatRow chat={item} onPress={open} />}
        ListHeaderComponent={header}
        ListEmptyComponent={empty ?? undefined}
        ListFooterComponent={
          state.more === 'error' ? (
            <View style={styles.footer}>
              <Text tone="muted">{t('inbox.loadMoreFailed')}</Text>
              <Button label={t('common.retry')} onPress={list.retry} />
            </View>
          ) : state.more === 'loading' ? (
            <LoadingState rows={1} />
          ) : undefined
        }
        onEndReached={list.loadMore}
        onEndReachedThreshold={0.6}
        refreshControl={
          <RefreshControl
            refreshing={state.status === 'refreshing'}
            onRefresh={async () => {
              await list.refresh();
              inboxStore.bump();
            }}
            tintColor={colors.accent}
            colors={[colors.accent]}
            progressBackgroundColor={colors.raised}
          />
        }
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        removeClippedSubviews
        contentContainerStyle={[styles.content, contentColumn]}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.page },
  content: { paddingHorizontal: space[4], paddingBottom: space[8] },
  header: { gap: space[3], paddingBottom: space[2] },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  footer: { gap: space[3], paddingVertical: space[4] },
});
