import { Stack, useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { FlatList, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { contentColumn } from '../../components/layout/column.ts';
import { ProjectChip } from '../../components/layout/project-chip.tsx';
import { ProjectTitle } from '../../components/layout/project-title.tsx';
import { Screen } from '../../components/layout/screen.tsx';
import { EmptyState } from '../../components/states/empty-state.tsx';
import { ErrorState } from '../../components/states/error-state.tsx';
import { LoadingState } from '../../components/states/loading-state.tsx';
import { TicketCard } from '../../components/support/ticket-card.tsx';
import { Button } from '../../components/ui/button.tsx';
import { Chip } from '../../components/ui/chip.tsx';
import { Text } from '../../components/ui/text.tsx';
import type { TicketRow } from '../../contracts/tickets.ts';
import { useTicketVersion } from '../../lib/data/ticket-store.ts';
import { usePagedList } from '../../lib/data/use-paged-list.ts';
import { t } from '../../lib/i18n/index.ts';
import { RequireRoute } from '../../lib/nav/require-route.tsx';
import { useOffline } from '../../lib/net/use-offline.ts';
import { useProject } from '../../lib/session/project-context.tsx';
import { useMe, useSession } from '../../lib/session/session-context.tsx';
import {
  canRaise,
  firstTab,
  listScope,
  TICKET_TABS,
  type TicketTab,
} from '../../lib/support/status.ts';
import { layout, space } from '../../theme/theme.ts';
import { useTheme } from '../../theme/theme-context.tsx';

type Counts = Record<TicketTab, number>;

// Support (M11 S2, S3): a client user's own tickets, or for staff the tickets of every client project. The list does not
// follow the project chosen elsewhere for staff. New ticket is the one primary button (client users only).
function SupportScreen() {
  const me = useMe();
  const project = useProject();
  const selected = project.status === 'ready' && project.project ? project.project.id : null;
  const scope = listScope(me.role, selected);
  if (!scope) {
    return (
      <Screen edges={['bottom']}>
        {project.status === 'loading' ? (
          <LoadingState rows={3} />
        ) : (
          <EmptyState
            icon="tasks"
            title={t('support.noProject.title')}
            body={t('support.noProject.body')}
          />
        )}
      </Screen>
    );
  }
  return <SupportList projectId={scope.projectId} role={me.role} />;
}

function SupportList({
  projectId,
  role,
}: {
  projectId: string | undefined;
  role: 'client' | 'manager' | 'super_admin';
}) {
  const { colors } = useTheme();
  const router = useRouter();
  const { api } = useSession();
  const offline = useOffline();
  const [tab, setTab] = useState<TicketTab>(firstTab(role));
  const staff = role !== 'client';
  const key = `${projectId ?? 'all'}|${tab}`;
  const list = usePagedList<TicketRow, Counts>(key, async (page) => {
    const res = await api.tickets({
      projectId,
      status: tab === 'all' ? undefined : tab,
      page,
    });
    // The api counts the three statuses; All is their sum.
    const { open, in_progress, resolved } = res.counts;
    return {
      rows: res.rows,
      total: res.total,
      extra: { open, in_progress, resolved, all: open + in_progress + resolved },
    };
  });
  const { state } = list;

  // Back from the form or from a ticket the person changed: ask again, quietly.
  const version = useTicketVersion();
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
    (row: TicketRow) =>
      router.push({ pathname: '/support/[id]', params: { id: row.id, projectId: row.projectId } }),
    [router],
  );

  const chips = TICKET_TABS.map((x) => {
    const n = state.extra?.[x];
    return (
      <Chip
        key={x}
        label={n === undefined ? t(`support.tabs.${x}`) : `${t(`support.tabs.${x}`)} ${n}`}
        selected={tab === x}
        onPress={() => setTab(x)}
      />
    );
  });

  const header = (
    <View style={styles.header}>
      {staff ? null : <ProjectChip />}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.chips}
      >
        {chips}
      </ScrollView>
    </View>
  );

  let empty: React.ReactNode = null;
  if (state.status === 'loading') empty = <LoadingState rows={4} />;
  else if (state.status === 'error')
    empty = <ErrorState error={state.error} onRetry={list.retry} />;
  else if (state.rows.length === 0) {
    empty = (
      <EmptyState
        icon="tasks"
        title={t(staff ? 'support.emptyStaff.title' : 'support.empty.title')}
        body={t(staff ? 'support.emptyStaff.body' : 'support.empty.body')}
      />
    );
  }

  return (
    <Screen
      edges={['bottom']}
      scroll={false}
      padded={false}
      footer={
        canRaise(role) ? (
          <Button
            variant="primary"
            label={t('support.newTicket')}
            disabled={offline}
            onPress={() => router.push('/support/new')}
          />
        ) : undefined
      }
    >
      <FlatList
        data={state.rows}
        keyExtractor={(r) => r.id}
        renderItem={({ item }) => <TicketCard row={item} showProject={staff} onPress={open} />}
        ItemSeparatorComponent={Gap}
        ListHeaderComponent={header}
        ListHeaderComponentStyle={styles.headerGap}
        ListEmptyComponent={empty ?? undefined}
        ListFooterComponent={
          state.rows.length > 0 ? (
            <View style={styles.footer}>
              {state.more === 'loading' ? <LoadingState rows={1} /> : null}
              {state.more === 'error' ? (
                <>
                  <Text tone="muted" style={styles.center}>
                    {t('support.loadMoreFailed')}
                  </Text>
                  <Button label={t('common.retry')} onPress={list.retry} />
                </>
              ) : null}
              <Text variant="label" tone="muted" style={styles.center}>
                {t('support.count', { shown: state.rows.length, total: state.total })}
              </Text>
            </View>
          ) : undefined
        }
        onEndReached={list.loadMore}
        onEndReachedThreshold={0.6}
        refreshControl={
          <RefreshControl
            refreshing={state.status === 'refreshing'}
            onRefresh={list.refresh}
            tintColor={colors.accent}
            colors={[colors.accent]}
            progressBackgroundColor={colors.raised}
          />
        }
        removeClippedSubviews
        initialNumToRender={8}
        windowSize={9}
        contentContainerStyle={[styles.content, contentColumn]}
      />
    </Screen>
  );
}

const Gap = () => <View style={{ height: layout.list }} />;

/** Setup for a client user (the client project's name under the title), Agency for staff (every client project). */
function Header() {
  const staff = useMe().role !== 'client';
  return (
    <Stack.Screen
      options={
        staff
          ? { title: t('support.titleStaff') }
          : { headerTitle: () => <ProjectTitle title={t('support.title')} /> }
      }
    />
  );
}

export default function Support() {
  return (
    <RequireRoute path="/support">
      <Header />
      <SupportScreen />
    </RequireRoute>
  );
}

const styles = StyleSheet.create({
  content: { padding: space[4], paddingBottom: space[8] },
  header: { gap: space[3] },
  headerGap: { marginBottom: space[3] },
  chips: { flexDirection: 'row', gap: space[2], paddingVertical: space[1] },
  footer: { gap: space[2], paddingTop: space[4] },
  center: { textAlign: 'center' },
});
