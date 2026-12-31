import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ChatRow } from '../../components/inbox/chat-row.tsx';
import { NumberButton } from '../../components/inbox/number-button.tsx';
import { AttentionNotice, ImportStrip } from '../../components/inbox/number-notices.tsx';
import { contentColumn } from '../../components/layout/column.ts';
import { ProjectChip } from '../../components/layout/project-chip.tsx';
import { ProjectGate } from '../../components/layout/project-screen.tsx';
import { withSides } from '../../components/layout/screen.tsx';
import { TabHeader } from '../../components/layout/tab-header.tsx';
import { EmptyState } from '../../components/states/empty-state.tsx';
import { ErrorState } from '../../components/states/error-state.tsx';
import { LoadingState } from '../../components/states/loading-state.tsx';
import { Button } from '../../components/ui/button.tsx';
import { SearchField } from '../../components/ui/search-field.tsx';
import { Segmented } from '../../components/ui/segmented.tsx';
import { Text } from '../../components/ui/text.tsx';
import type { InboxChat, InboxTab as Tab } from '../../contracts/inbox.ts';
import { inboxStore, useInboxVersion } from '../../lib/data/inbox-store.ts';
import { numberFilter, useChosenNumber, useNumbers } from '../../lib/data/number-filter.ts';
import { useCursorList } from '../../lib/data/use-cursor-list.ts';
import { t } from '../../lib/i18n/index.ts';
import {
  activeNumberId,
  chosenIsGone,
  numberName,
  rowsNameTheirNumber,
} from '../../lib/inbox/numbers.ts';
import { mayOpen } from '../../lib/nav/menu.ts';
import { useAccess } from '../../lib/nav/use-access.ts';
import { useSession } from '../../lib/session/session-context.tsx';
import { space } from '../../theme/theme.ts';
import { themed, useTheme } from '../../theme/theme-context.tsx';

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
  const { colors } = useTheme();
  const styles = useStyles();
  const router = useRouter();
  const { api } = useSession();
  // Whoever may open the integrations is taken there from the broken-number notice.
  const { me } = useAccess();
  const mayFix = mayOpen(me, '/integrations', projectId);
  const [tab, setTab] = useState<Tab>('all');
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');

  // The api searches from two characters; the box follows 400 ms after the last key.
  useEffect(() => {
    const id = setTimeout(() => setQ(search.trim().length >= 2 ? search.trim() : ''), 400);
    return () => clearTimeout(id);
  }, [search]);

  // The numbers of this client project, for the number button and the sheet (the Unread chip count follows them too).
  const numbers = useNumbers();
  const chosen = useChosenNumber();
  const summaryVersion = useInboxVersion();
  // biome-ignore lint/correctness/useExhaustiveDependencies: `summaryVersion` asks again after a chat was read or marked
  useEffect(() => {
    let live = true;
    api
      .inboxSummary(projectId)
      .then((s) => live && numberFilter.setNumbers(s.numbers))
      .catch(() => undefined); // the button simply stays as it was
    return () => {
      live = false;
    };
  }, [api, projectId, summaryVersion]);
  const numberId = activeNumberId(chosen, numbers);
  const gone = chosenIsGone(chosen, numbers);
  const named = rowsNameTheirNumber(numberId ?? null, numbers);
  const nameOf = useCallback(
    (c: InboxChat) => {
      const n = numbers.find((x) => x.id === c.numberId);
      return n ? numberName(n) : (c.numberLabel ?? '');
    },
    [numbers],
  );
  const buttonName = gone
    ? t('inbox.numbers.choose')
    : numberId
      ? numberName(numbers.find((n) => n.id === numberId) ?? { id: '', label: null, phoneE164: '' })
      : t('inbox.numbers.all');
  // The Unread count is for the chosen number, or for all of them.
  const unreadCount = numbers
    .filter((n) => !numberId || n.id === numberId)
    .reduce((sum, n) => sum + n.unreadChats, 0);
  const { fontScale } = useWindowDimensions();
  // At large text sizes the button does not fit beside the search field: it moves below it.
  const stacked = fontScale > 1.3;

  const list = useCursorList<Row, null>(
    `${projectId}|${tab}|${q}|${numberId ?? ''}`,
    async (cursor) => {
      const res = await api.inboxChats(projectId, { tab, q: q || undefined, numberId, cursor });
      return {
        rows: res.chats.map((c) => ({ ...c, id: c.conversationId })),
        nextCursor: res.nextCursor,
        extra: null,
      };
    },
  );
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
  // Pinned above the list: the title, project, search and tabs never scroll away.
  const pinned = useMemo(
    () => (
      <View style={[styles.pinned, contentColumn]}>
        <TabHeader title={t('shell.tabs.inbox')} />
        <ProjectChip />
        <View style={stacked ? styles.stack : styles.searchRow}>
          <View style={styles.grow}>
            <SearchField value={search} onChangeText={setSearch} placeholder={t('inbox.search')} />
          </View>
          {numbers.length > 0 ? <NumberButton name={buttonName} /> : null}
        </View>
        <Segmented
          segments={TABS.map((id) => ({
            id,
            label: t(`inbox.tabs.${id}`),
            count: id === 'unread' ? unreadCount : undefined,
          }))}
          value={tab}
          onChange={setTab}
        />
      </View>
    ),
    [search, tab, stacked, numbers, buttonName, unreadCount, styles],
  );
  // Notices about the numbers scroll with the list.
  const header = useMemo(
    () => (
      <View style={styles.header}>
        <AttentionNotice
          numbers={numbers}
          onOpen={mayFix ? () => router.push('/integrations/whatsapp') : undefined}
        />
        <ImportStrip numbers={numbers} />
      </View>
    ),
    [numbers, styles, mayFix, router],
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
      {pinned}
      <FlatList
        data={state.rows}
        keyExtractor={(row) => row.id}
        renderItem={({ item }) => (
          <ChatRow chat={item} onPress={open} numberName={named ? nameOf(item) : undefined} />
        )}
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

const useStyles = themed((colors) =>
  StyleSheet.create({
    page: { flex: 1, backgroundColor: colors.page },
    content: { paddingHorizontal: space[4], paddingBottom: space[8] },
    pinned: { gap: space[3], paddingHorizontal: space[4], paddingBottom: space[3] },
    header: { gap: space[3], paddingBottom: space[2] },
    searchRow: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
    stack: { gap: space[2] },
    grow: { flex: 1 },
    footer: { gap: space[3], paddingVertical: space[4] },
  }),
);
