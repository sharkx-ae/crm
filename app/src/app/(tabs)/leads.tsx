import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FlatList,
  type FlatListProps,
  Pressable,
  RefreshControl,
  StyleSheet,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ProjectIcon } from '../../components/clients/project-icon.tsx';
import { contentColumn } from '../../components/layout/column.ts';
import { GridRow } from '../../components/layout/grid-row.tsx';
import { withSides } from '../../components/layout/screen.tsx';
import { TabHeader } from '../../components/layout/tab-header.tsx';
import { LeadCard } from '../../components/leads/lead-card.tsx';
import { EmptyState } from '../../components/states/empty-state.tsx';
import { ErrorState } from '../../components/states/error-state.tsx';
import { LoadingState } from '../../components/states/loading-state.tsx';
import { Button } from '../../components/ui/button.tsx';
import { Chip } from '../../components/ui/chip.tsx';
import { Icon } from '../../components/ui/icon.tsx';
import { SearchField } from '../../components/ui/search-field.tsx';
import { Text } from '../../components/ui/text.tsx';
import type { ClientLeadRow, StaffLeadRow } from '../../contracts/leads.ts';
import { useLeadVersion } from '../../lib/data/lead-store.ts';
import { activeFilterCount, hasAnyFilter, useLeadsQuery } from '../../lib/data/leads-query.tsx';
import { usePagedList } from '../../lib/data/use-paged-list.ts';
import { receivedRange } from '../../lib/format/day-range.ts';
import { t } from '../../lib/i18n/index.ts';
import { anchorRow } from '../../lib/layout/dialog.ts';
import { cardColumns, chunk } from '../../lib/layout/size-class.ts';
import { useSizeClass } from '../../lib/layout/use-size-class.ts';
import { boxAfterQuery, needsQuery, searchWords } from '../../lib/leads/search-box.ts';
import { useOffline } from '../../lib/net/use-offline.ts';
import { useProject } from '../../lib/session/project-context.tsx';
import { useSession } from '../../lib/session/session-context.tsx';
import { layout, MIN_TARGET, radius, space } from '../../theme/theme.ts';
import { themed, useTheme } from '../../theme/theme-context.tsx';

type Row = ClientLeadRow | StaffLeadRow;
type Meta = {
  counts: Record<string, number>;
  sources: string[];
  owners: { id: string; name: string }[];
};
const TABS = ['all', 'unreviewed', 'mql', 'sql', 'not_qualified'] as const;
// Module level on purpose: a FlatList does not accept a new viewability config or callback while it is mounted.
const VIEWABILITY = { itemVisiblePercentThreshold: 10 };

export default function LeadsTab() {
  const project = useProject();
  if (project.status === 'loading') {
    return (
      <Shell>
        <LoadingState />
      </Shell>
    );
  }
  if (project.status === 'error') {
    return (
      <Shell>
        <ErrorState error={project.error} onRetry={project.reload} />
      </Shell>
    );
  }
  if (!project.project) {
    // Staff with no client project: one sentence and no create button (creating one is web only, R6).
    return (
      <Shell>
        <EmptyState
          icon="userplus"
          title={t('leads.picker.noneTitle')}
          body={t('leads.picker.noneBody')}
        />
      </Shell>
    );
  }
  return <LeadsList projectId={project.project.id} timeZone={project.project.timezone} />;
}

function Shell({ children }: { children: React.ReactNode }) {
  const styles = useStyles();
  return (
    <SafeAreaView edges={withSides(['top'])} style={styles.page}>
      <View style={[styles.pad, contentColumn]}>
        <TabHeader title={t('shell.tabs.leads')} />
        {children}
      </View>
    </SafeAreaView>
  );
}

function LeadsList({ projectId, timeZone }: { projectId: string; timeZone: string }) {
  const { colors } = useTheme();
  const styles = useStyles();
  const router = useRouter();
  const { api, state: session } = useSession();
  const offline = useOffline();
  const forClient = session.status === 'signedIn' && session.me.role === 'client';
  const project = useProject();
  const { filters, set, clear, reportPage } = useLeadsQuery();
  const [search, setSearch] = useState(filters.q);
  // M9: one card per row on a phone, two from 600 pt; chips wrap instead of scrolling off a wide screen.
  const { sizeClass } = useSizeClass();
  const columns = cardColumns(sizeClass);

  // The search box types freely; the list follows 400 ms after the last key.
  useEffect(() => {
    const id = setTimeout(
      () => needsQuery(search, filters.q) && set({ q: searchWords(search) }),
      400,
    );
    return () => clearTimeout(id);
  }, [search, filters.q, set]);
  // Follow the list only when its query changed from outside (Clear, a tap from Overview); never rewrite what is typed.
  useEffect(() => setSearch((typed) => boxAfterQuery(typed, filters.q)), [filters.q]);

  const range = useMemo(
    () => receivedRange(filters.received, timeZone),
    [filters.received, timeZone],
  );
  const key = [
    projectId,
    filters.tab,
    filters.q,
    filters.source,
    filters.owner,
    filters.received,
  ].join('|');
  const list = usePagedList<Row, Meta>(key, async (page) => {
    const res = await api.leads({
      projectId,
      tab: filters.tab,
      q: filters.q || undefined,
      source: filters.source ?? undefined,
      owner: filters.owner ?? undefined,
      ...range,
      page,
    });
    return {
      rows: res.rows,
      total: res.total,
      extra: {
        counts: res.counts,
        sources: res.sources,
        owners: res.view === 'staff' ? res.owners.map((o) => ({ id: o.id, name: o.name })) : [],
      },
    };
  });
  const { state } = list;

  useEffect(() => {
    if (state.extra)
      reportPage({ total: state.total, sources: state.extra.sources, owners: state.extra.owners });
  }, [state.total, state.extra, reportPage]);

  // Back from a lead the person changed (marked, assigned): fetch page 1 again, quietly.
  const version = useLeadVersion();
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
    (row: { id: string }) =>
      router.push({ pathname: '/lead/[id]', params: { id: row.id, projectId } }),
    [router, projectId],
  );
  const rows = useMemo(() => chunk(state.rows, columns), [state.rows, columns]);

  // The window changed width (rotation, a fold, split-screen) and the grid went from 1 to 2 columns or back: the same
  // pixel offset would show other leads, so keep the first lead that was on screen at the top.
  const listRef = useRef<FlatList<Row[]>>(null);
  const anchorId = useRef<string | null>(null);
  const onViewable = useRef<NonNullable<FlatListProps<Row[]>['onViewableItemsChanged']>>(
    ({ viewableItems }) => {
      const first = viewableItems[0]?.item?.[0]?.id;
      if (first) anchorId.current = first;
    },
  ).current;
  const lastColumns = useRef(columns);
  useEffect(() => {
    if (lastColumns.current === columns) return;
    lastColumns.current = columns;
    const index = anchorRow(
      state.rows.map((r) => r.id),
      anchorId.current,
      columns,
    );
    if (index === null) return;
    // Row 0 is the list's own top: show the header too, not just the first card.
    if (index === 0) listRef.current?.scrollToOffset({ offset: 0, animated: false });
    else listRef.current?.scrollToIndex({ index, animated: false });
  }, [columns, state.rows]);
  const filtered = hasAnyFilter(filters);
  const badge = activeFilterCount(filters);

  const tabChips = TABS.map((tab) => {
    const n = state.extra?.counts[tab];
    return (
      <Chip
        key={tab}
        label={n === undefined ? t(`leads.tabs.${tab}`) : `${t(`leads.tabs.${tab}`)} ${n}`}
        selected={filters.tab === tab}
        onPress={() => set({ tab })}
      />
    );
  });

  // Pinned above the list: the title, project, search and tabs never scroll away.
  const pinned = (
    <View style={[styles.headerBox, styles.pinned, contentColumn]}>
      <TabHeader title={t('shell.tabs.leads')} />
      {project.status === 'ready' && project.canChoose && project.project ? (
        <View style={styles.row}>
          <Chip
            label={project.project.name}
            leading={<ProjectIcon project={project.project} size={22} />}
            trailingIcon="down"
            onPress={() => router.push('/project-picker')}
          />
        </View>
      ) : null}
      <View style={styles.searchRow}>
        <SearchField value={search} onChangeText={setSearch} placeholder={t('leads.search')} />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('leads.moreFilters')}
          accessibilityState={{ selected: badge > 0 }}
          onPress={() => router.push('/lead-filters')}
          style={[styles.filterBtn, badge > 0 && styles.filterOn]}
        >
          <Icon name="filter" size={22} />
          {badge > 0 ? (
            <View style={styles.badge}>
              <Text variant="label" tone="onAccent" style={styles.badgeText}>
                {badge}
              </Text>
            </View>
          ) : null}
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('reports.export.button')}
          onPress={() => router.push({ pathname: '/export-sheet', params: { kind: 'leads' } })}
          style={styles.filterBtn}
        >
          <Icon name="share" size={22} />
        </Pressable>
      </View>
      <View style={styles.chipsWrap}>{tabChips}</View>
    </View>
  );

  let empty: React.ReactNode = null;
  if (state.status === 'loading') empty = <LoadingState rows={5} />;
  else if (state.status === 'error')
    empty = <ErrorState error={state.error} onRetry={list.retry} />;
  else if (state.rows.length === 0 && filtered) {
    empty = (
      <EmptyState
        icon="search"
        title={t('leads.noResults.title')}
        body={t('leads.noResults.body')}
        actionLabel={t('leads.noResults.action')}
        onAction={() => {
          clear();
          setSearch('');
        }}
      />
    );
  } else if (state.rows.length === 0) {
    empty = (
      <EmptyState icon="userplus" title={t('leads.empty.title')} body={t('leads.empty.body')} />
    );
  }

  return (
    <SafeAreaView edges={withSides(['top'])} style={styles.page}>
      {pinned}
      <FlatList
        ref={listRef}
        onViewableItemsChanged={onViewable}
        viewabilityConfig={VIEWABILITY}
        onScrollToIndexFailed={({ index, averageItemLength }) =>
          listRef.current?.scrollToOffset({ offset: index * averageItemLength, animated: false })
        }
        data={rows}
        keyExtractor={(row) => row[0]?.id ?? 'empty'}
        renderItem={({ item }) => (
          <GridRow
            items={item}
            columns={columns}
            render={(row) => (
              <LeadCard
                row={row}
                onPress={open}
                forClient={forClient}
                action={
                  forClient && row.status === 'new' ? (
                    <Button
                      label={t('leads.detail.mark')}
                      disabled={offline}
                      accessibilityLabel={`${t('leads.detail.mark')}: ${row.name ?? t('leads.detail.unnamed')}`}
                      onPress={() =>
                        router.push({
                          pathname: '/lead-mark',
                          params: { id: row.id, projectId },
                        })
                      }
                    />
                  ) : undefined
                }
              />
            )}
          />
        )}
        ItemSeparatorComponent={Gap}
        ListEmptyComponent={empty ?? undefined}
        ListFooterComponent={
          state.rows.length > 0 ? (
            <View style={styles.footer}>
              {state.more === 'loading' ? <LoadingState rows={1} /> : null}
              {state.more === 'error' ? (
                <>
                  <Text tone="muted" style={styles.center}>
                    {t('leads.loadMoreFailed')}
                  </Text>
                  <Button label={t('common.retry')} onPress={list.retry} />
                </>
              ) : null}
              <Text variant="label" tone="muted" style={styles.center}>
                {t('leads.count', { shown: state.rows.length, total: state.total })}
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
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        removeClippedSubviews
        initialNumToRender={8}
        windowSize={9}
        contentContainerStyle={[styles.content, contentColumn]}
      />
    </SafeAreaView>
  );
}

const Gap = () => <View style={{ height: layout.list }} />;

const useStyles = themed((colors) =>
  StyleSheet.create({
    page: { flex: 1, backgroundColor: colors.page },
    pad: { paddingHorizontal: space[4], gap: space[4] },
    content: { paddingHorizontal: space[4], paddingBottom: space[8] },
    headerBox: { gap: space[3] },
    pinned: { paddingHorizontal: space[4], paddingBottom: space[3] },
    row: { flexDirection: 'row' },
    searchRow: { flexDirection: 'row', gap: space[2], alignItems: 'center' },
    chipsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2], paddingVertical: space[1] },
    filterBtn: {
      width: MIN_TARGET,
      height: MIN_TARGET,
      borderRadius: radius.control,
      borderWidth: 1,
      borderColor: colors.lineStrong,
      backgroundColor: colors.panel,
      alignItems: 'center',
      justifyContent: 'center',
    },
    filterOn: { borderColor: colors.accent, backgroundColor: colors.accentSoft },
    badge: {
      position: 'absolute',
      top: -6,
      end: -6,
      minWidth: 20,
      height: 20,
      borderRadius: 10,
      backgroundColor: colors.accent,
      alignItems: 'center',
      justifyContent: 'center',
    },
    badgeText: { color: colors.onFill, lineHeight: 16 },
    footer: { gap: space[3], paddingVertical: space[4] },
    center: { textAlign: 'center' },
  }),
);
