import { Stack, useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, View } from 'react-native';
import { ClientCard } from '../components/clients/client-card.tsx';
import { contentColumn } from '../components/layout/column.ts';
import { GridRow } from '../components/layout/grid-row.tsx';
import { Screen } from '../components/layout/screen.tsx';
import { EmptyState } from '../components/states/empty-state.tsx';
import { ErrorState } from '../components/states/error-state.tsx';
import { LoadingState } from '../components/states/loading-state.tsx';
import { OfflineBanner } from '../components/states/offline-banner.tsx';
import { Button } from '../components/ui/button.tsx';
import { KpiTile } from '../components/ui/kpi-tile.tsx';
import { SearchField } from '../components/ui/search-field.tsx';
import { useToast } from '../components/ui/toast.tsx';
import { can } from '../contracts/session.ts';
import { latestGate } from '../lib/data/latest-gate.ts';
import { clientsChanged } from '../lib/data/signal.ts';
import { useKeptResource } from '../lib/data/use-kept-resource.ts';
import { useRefreshOnReturn } from '../lib/data/use-list-refresh.ts';
import { t } from '../lib/i18n/index.ts';
import { cardColumns, chunk } from '../lib/layout/size-class.ts';
import { useSizeClass } from '../lib/layout/use-size-class.ts';
import { RequireRoute } from '../lib/nav/require-route.tsx';
import { useOffline } from '../lib/net/use-offline.ts';
import { count } from '../lib/reports/numbers.ts';
import { useProject } from '../lib/session/project-context.tsx';
import { useMe, useSession } from '../lib/session/session-context.tsx';
import { layout, space } from '../theme/theme.ts';
import { useTheme } from '../theme/theme-context.tsx';

const TILES = [
  { key: 'newToday', line: 'blue' },
  { key: 'unreplied', line: 'violet' },
  { key: 'overdue', line: 'rose' },
  { key: 'toFix', line: 'blue' },
] as const;

// Every client project of the agency (M19 S1): four totals that ignore the search, then a card each. Opening one makes it
// the client project of the whole app.
function Clients() {
  const { colors } = useTheme();
  const router = useRouter();
  const { api } = useSession();
  const me = useMe();
  const toast = useToast();
  const openProject = useProject().open;
  const offline = useOffline();
  const { sizeClass } = useSizeClass();
  const columns = cardColumns(sizeClass);
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  useEffect(() => {
    const id = setTimeout(() => setQ(search.trim().slice(0, 100)), 400);
    return () => clearTimeout(id);
  }, [search]);

  const { state, reload, refresh } = useKeptResource(q, () => api.clients(q || undefined));
  useRefreshOnReturn(clientsChanged.use(), refresh);
  const [pulling, setPulling] = useState(false);

  const data = state.status === 'ready' ? state.data : null;
  const rows = useMemo(() => chunk(data?.rows ?? [], columns), [data, columns]);
  // One made after sign-in is in this list but not yet in the app's own: that list is asked for again first, and Overview
  // opens only when the tapped client project is the chosen one (M23-17). Only the latest tap counts, and none after leaving.
  const taps = useRef(latestGate()).current;
  useFocusEffect(useCallback(() => () => void taps.next(), [taps]));
  const open = useCallback(
    async (id: string) => {
      const mine = taps.next();
      const ok = await openProject(id, () => taps.isLatest(mine));
      if (!taps.isLatest(mine)) return;
      if (ok) router.dismissTo('/overview');
      else toast(t('clients.openFailed'), 'error');
    },
    [openProject, router, taps, toast],
  );
  const actions = useCallback(
    (id: string) => router.push({ pathname: '/client-actions', params: { id } }),
    [router],
  );
  const mayCreate = can(me, 'project.create');

  let empty: React.ReactNode = null;
  if (state.status === 'loading') empty = <LoadingState rows={4} />;
  else if (state.status === 'error') empty = <ErrorState error={state.error} onRetry={reload} />;
  else if (q)
    empty = (
      <EmptyState
        icon="search"
        title={t('clients.empty.matchTitle')}
        body={t('clients.empty.matchBody')}
      />
    );
  else
    empty = (
      <EmptyState
        icon="briefcase"
        title={t('clients.empty.title')}
        body={t(mayCreate ? 'clients.empty.bodyCreate' : 'clients.empty.bodyWait')}
      />
    );

  return (
    <Screen
      edges={['bottom']}
      scroll={false}
      padded={false}
      footer={
        mayCreate ? (
          <Button
            variant="primary"
            icon="plus"
            label={t('clients.new')}
            disabled={offline}
            onPress={() => router.push('/client-new')}
          />
        ) : undefined
      }
    >
      <FlatList
        data={rows}
        keyExtractor={(row) => row[0]?.id ?? 'empty'}
        renderItem={({ item }) => (
          <GridRow
            items={item}
            columns={columns}
            render={(row) => <ClientCard row={row} onOpen={open} onActions={actions} />}
          />
        )}
        ItemSeparatorComponent={Gap}
        ListHeaderComponent={
          data || q ? (
            <View style={styles.head}>
              {data ? (
                <View style={styles.tiles}>
                  {TILES.map(({ key, line }) => (
                    <KpiTile
                      key={key}
                      line={line}
                      label={t(`clients.kpi.${key}`)}
                      value={count(data.totals[key])}
                    />
                  ))}
                </View>
              ) : null}
              <SearchField
                value={search}
                onChangeText={setSearch}
                placeholder={t('clients.search')}
              />
            </View>
          ) : undefined
        }
        ListEmptyComponent={empty ?? undefined}
        refreshControl={
          <RefreshControl
            refreshing={pulling}
            onRefresh={async () => {
              setPulling(true);
              await refresh();
              setPulling(false);
            }}
            tintColor={colors.accent}
            colors={[colors.accent]}
            progressBackgroundColor={colors.raised}
          />
        }
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        initialNumToRender={6}
        windowSize={7}
        contentContainerStyle={[styles.content, contentColumn]}
      />
    </Screen>
  );
}

const Gap = () => <View style={{ height: layout.list }} />;

export default function ClientsRoute() {
  return (
    <RequireRoute path="/clients">
      <Stack.Screen options={{ title: t('clients.title') }} />
      <OfflineBanner />
      <Clients />
    </RequireRoute>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: space[4], paddingBottom: space[8] },
  head: { gap: space[3], paddingTop: space[2], paddingBottom: space[3] },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
});
