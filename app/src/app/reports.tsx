import { Stack, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { GridRow } from '../components/layout/grid-row.tsx';
import { ProjectChip } from '../components/layout/project-chip.tsx';
import { ProjectTitle } from '../components/layout/project-title.tsx';
import { Screen } from '../components/layout/screen.tsx';
import { SourceMark } from '../components/leads/source-mark.tsx';
import { sourceName } from '../components/leads/source-tag.tsx';
import { BarRows } from '../components/reports/bar-rows.tsx';
import { ChartCard } from '../components/reports/chart-card.tsx';
import { ColumnChart } from '../components/reports/column-chart.tsx';
import { DimensionCard } from '../components/reports/dimension-card.tsx';
import { TrendChart } from '../components/reports/trend-chart.tsx';
import { EmptyState } from '../components/states/empty-state.tsx';
import { ErrorState } from '../components/states/error-state.tsx';
import { LoadingState } from '../components/states/loading-state.tsx';
import { OfflineNotice } from '../components/states/offline-banner.tsx';
import { Button } from '../components/ui/button.tsx';
import { Chip } from '../components/ui/chip.tsx';
import { Icon } from '../components/ui/icon.tsx';
import { KpiTile } from '../components/ui/kpi-tile.tsx';
import { Text } from '../components/ui/text.tsx';
import type { LeadStatus } from '../contracts/common.ts';
import type { ReportsBreakdown } from '../contracts/reports.ts';
import { useLeadsQuery } from '../lib/data/leads-query.tsx';
import { reportKey, reportsStore, useReportsStore } from '../lib/data/reports-store.ts';
import { useKeptResource } from '../lib/data/use-kept-resource.ts';
import { TAB_OF_STATUS } from '../lib/format/overview-panels.ts';
import { t } from '../lib/i18n/index.ts';
import { cardColumns, chunk, kpiColumns } from '../lib/layout/size-class.ts';
import { useSizeClass } from '../lib/layout/use-size-class.ts';
import { onlyFilter } from '../lib/leads/filters.ts';
import { RequireRoute } from '../lib/nav/require-route.tsx';
import { useOffline } from '../lib/net/use-offline.ts';
import {
  dayPoints,
  funnelParts,
  hourLabel,
  hoursSummary,
  perDaySummary,
  RESPONSE_BUCKETS,
  weekdayLabel,
  weekdaySummary,
} from '../lib/reports/charts.ts';
import { buildDimensions } from '../lib/reports/dimension-rows.ts';
import {
  type DimKey,
  type DimOpen,
  type DimSortKey,
  sortDimRows,
  TOP_ROWS,
} from '../lib/reports/dimensions.ts';
import { foldSources } from '../lib/reports/fold-sources.ts';
import { count, minutes } from '../lib/reports/numbers.ts';
import { filterCount, RANGE_PRESETS, toApiQuery } from '../lib/reports/query.ts';
import { reportTiles } from '../lib/reports/tiles.ts';
import { useProject } from '../lib/session/project-context.tsx';
import { useSession } from '../lib/session/session-context.tsx';
import { MIN_TARGET, space } from '../theme/theme.ts';
import { themed, useTheme } from '../theme/theme-context.tsx';

// Reports (M18 S1): the same report as the web's Reports page, as one scrolling screen: range, filters, six totals,
// leads per day, status funnel, response time, leads by platform, when leads arrive, then the breakdown as cards. The
// numbers come from the api's breakdown and are only drawn here. Opened from the Menu (M13) or by its path, /reports.
export default function ReportsRoute() {
  return (
    <RequireRoute path="/reports">
      <Stack.Screen options={{ headerTitle: () => <ProjectTitle title={t('reports.title')} /> }} />
      <ReportsGate />
    </RequireRoute>
  );
}

function ReportsGate() {
  const project = useProject();
  const projectId = project.status === 'ready' ? (project.project?.id ?? null) : null;
  const store = useReportsStore();
  // A change of client project starts the choices again. The project provider empties the store in its own effect, which
  // runs after this one, so this also runs again when the store is emptied under it: nothing is asked before it is set.
  const entered = store.projectId;
  useEffect(() => {
    if (projectId && entered !== projectId) reportsStore.enter(projectId);
  }, [projectId, entered]);

  if (project.status === 'ready' && project.project && store.projectId === project.project.id) {
    return (
      <ReportsBody
        key={project.project.id}
        projectId={project.project.id}
        timeZone={project.project.timezone}
      />
    );
  }
  return (
    <Screen edges={['bottom']}>
      {project.status === 'error' ? (
        <ErrorState error={project.error} onRetry={project.reload} />
      ) : project.status === 'ready' && !project.project ? (
        <EmptyState
          icon="leads"
          title={t('reports.noProject.title')}
          body={t('reports.noProject.body')}
        />
      ) : (
        <LoadingState rows={3} />
      )}
    </Screen>
  );
}

function ReportsBody({ projectId, timeZone }: { projectId: string; timeZone: string }) {
  const styles = useStyles();
  const router = useRouter();
  const { api } = useSession();
  const offline = useOffline();
  const leads = useLeadsQuery();
  const store = useReportsStore();
  const { choice } = store;
  const { sizeClass } = useSizeClass();

  const key = reportKey(projectId, choice);
  const data = useKeptResource(key, async () => {
    const asked = reportsStore.generation(); // an answer asked for before a sign-out is never kept
    const answer = await api.reportsBreakdown(projectId, toApiQuery(choice));
    reportsStore.learn(key, answer, asked); // dropped when it is no longer what is chosen
    return answer;
  });
  const [refreshing, setRefreshing] = useState(false);
  const refresh = async () => {
    setRefreshing(true);
    await data.refresh();
    setRefreshing(false);
  };

  const filters = filterCount(choice);
  const ready = data.state.status === 'ready' ? data.state.data : null;
  const pending = data.state.status === 'ready' && data.state.pending;
  // The file is written from the answer that is for what is chosen now; while a new one loads, Export is off.
  const canExport = reportsStore.exportable(projectId) !== null && !pending;

  // A tap on a bar or a row opens Leads with that one filter (the web's links do the same), clearing the others.
  const openLeads = (open: DimOpen) => {
    const patch =
      open.kind === 'source'
        ? { source: open.value }
        : open.kind === 'status'
          ? { tab: TAB_OF_STATUS[open.value as LeadStatus] }
          : open.kind === 'campaign'
            ? { q: open.value }
            : { owner: open.value };
    leads.set(onlyFilter(patch));
    router.navigate('/leads');
  };

  const customOn = choice.range.kind === 'custom';
  const days = ready?.perDay.length ?? 30;
  return (
    <Screen
      edges={['bottom']}
      onRefresh={refresh}
      refreshing={refreshing}
      header={
        <>
          <ProjectChip />
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            accessibilityRole="tablist"
            accessibilityLabel={t('reports.range.label')}
            contentContainerStyle={styles.chips}
          >
            {RANGE_PRESETS.map((d) => (
              <Chip
                key={d}
                label={t(`reports.range.${d}`)}
                selected={choice.range.kind === 'preset' && choice.range.days === d}
                onPress={() => reportsStore.setRange({ kind: 'preset', days: d })}
              />
            ))}
            <Chip
              label={t('reports.range.custom')}
              selected={customOn}
              onPress={() => router.push('/reports-range')}
            />
          </ScrollView>
          {ready ? (
            <Text variant="label" tone="muted" style={styles.sentence}>
              {t('reports.range.caption', { from: ready.from, to: ready.to })}
            </Text>
          ) : null}
          {offline ? <OfflineNotice /> : null}
        </>
      }
    >
      <Stack.Screen
        options={{
          headerRight: () => (
            <View style={styles.headerButtons}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('reports.export.button')}
                accessibilityState={{ disabled: !canExport }}
                disabled={!canExport}
                hitSlop={4}
                onPress={() =>
                  router.push({ pathname: '/export-sheet', params: { kind: 'report' } })
                }
                style={styles.filterButton}
              >
                <Icon name="share" size={22} />
              </Pressable>
              <FilterButton
                count={filters}
                onPress={() => router.push('/reports-filters')}
                disabled={!ready && data.state.status !== 'error'}
              />
            </View>
          ),
        }}
      />
      {data.state.status === 'loading' ? <LoadingState rows={4} /> : null}
      {data.state.status === 'error' ? (
        <ErrorState error={data.state.error} onRetry={data.reload} />
      ) : null}
      {ready ? (
        <View
          accessibilityState={{ busy: pending }}
          accessibilityLiveRegion="polite"
          style={[styles.body, pending && styles.dim]}
        >
          {ready.totals.leads === 0 ? (
            <EmptyState
              icon="filter"
              title={
                ready.custom
                  ? t('reports.empty.custom')
                  : t('reports.empty.title', { n: ready.range })
              }
              body={t('reports.empty.body')}
              actionLabel={filters > 0 ? t('reports.empty.clear') : undefined}
              onAction={filters > 0 ? () => reportsStore.clearFilters() : undefined}
            />
          ) : (
            <Report
              data={ready}
              days={days}
              timeZone={timeZone}
              columns={{ tiles: kpiColumns(sizeClass), cards: cardColumns(sizeClass) }}
              onOpen={openLeads}
            />
          )}
        </View>
      ) : null}
    </Screen>
  );
}

function FilterButton({
  count: n,
  onPress,
  disabled,
}: {
  count: number;
  onPress: () => void;
  disabled: boolean;
}) {
  const styles = useStyles();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={n > 0 ? t('reports.filters.openCount', { n }) : t('reports.filters.open')}
      accessibilityState={{ disabled }}
      disabled={disabled}
      hitSlop={4}
      onPress={onPress}
      style={styles.filterButton}
    >
      <Icon name="filter" size={22} />
      {n > 0 ? (
        <View style={styles.badge} importantForAccessibility="no-hide-descendants">
          <Text variant="label" tone="onAccent" style={styles.badgeText}>
            {n}
          </Text>
        </View>
      ) : null}
    </Pressable>
  );
}

function Report({
  data,
  days,
  timeZone,
  columns,
  onOpen,
}: {
  data: ReportsBreakdown;
  days: number;
  timeZone: string;
  columns: { tiles: 2 | 3; cards: 1 | 2 };
  onOpen: (open: DimOpen) => void;
}) {
  const { colors } = useTheme();
  const styles = useStyles();
  const [showAll, setShowAll] = useState(false);
  const { dim, sort } = useReportsStore();
  const zone = timeZone;
  const tiles = useMemo(() => reportTiles(data), [data]);
  const points = useMemo(() => dayPoints(data), [data]);
  const dims = useMemo(
    () =>
      buildDimensions(data, {
        source: (s) => sourceName(s),
        status: (s) => t(`leads.status.${s as LeadStatus}`),
        noCampaign: t('reports.dim.noCampaign'),
        unnamedCampaign: (tail) => t('reports.dim.unnamedCampaign', { tail }),
        unassigned: t('reports.dim.unassigned'),
      }),
    [data],
  );
  // Owner is staff only: the api left it out for a client user, so a stale choice of it falls back to the first.
  const shown = dims.find((d) => d.key === dim) ?? dims[0];
  const rows = useMemo(() => sortDimRows(shown?.rows ?? [], sort), [shown, sort]);
  const visible = showAll ? rows : rows.slice(0, TOP_ROWS);
  const sortKey: DimSortKey = sort.sort || 'leads';
  const hasPrevious = data.previous.leads > 0;

  const funnel = funnelParts(data.totals);
  const funnelFill = {
    new: colors.neutral,
    mql: colors.yan.blue,
    sql: colors.yan.violet,
    not_qualified: colors.danger,
  };
  const platforms = foldSources(data.bySource.map((s) => ({ source: s.source, count: s.leads })));
  const peakSource = platforms[0];

  return (
    <View style={styles.body}>
      <View style={styles.grid}>
        {tiles.map((tile) => (
          <KpiTile
            key={tile.key}
            label={tile.label}
            value={tile.value}
            columns={columns.tiles}
            icon={tile.icon}
            line={tile.line}
            caption={tile.caption}
            captionSpoken={tile.spoken}
          />
        ))}
      </View>

      <ChartCard
        title={t('reports.perDay.title')}
        caption={perDaySummary(points)}
        table={{
          heads: hasPrevious
            ? [t('reports.perDay.tableDay'), t('reports.perDay.tableLeads'), previousLegend(days)]
            : [t('reports.perDay.tableDay'), t('reports.perDay.tableLeads')],
          rows: points.map((p) =>
            hasPrevious
              ? [p.label, count(p.count), count(p.previous ?? 0)]
              : [p.label, count(p.count)],
          ),
        }}
      >
        <TrendChart
          points={points}
          label={`${t('reports.perDay.title')}. ${t('reports.perDay.caption', { zone })} ${perDaySummary(points)}`}
          currentLegend={t('reports.perDay.current')}
          previousLegend={hasPrevious ? previousLegend(days) : null}
        />
      </ChartCard>

      <ChartCard
        title={t('reports.funnel.title')}
        caption={t('reports.funnel.caption')}
        table={{
          heads: [t('reports.col.name'), t('reports.col.leads'), t('reports.funnel.tableShare')],
          rows: funnel.map((p) => [t(`leads.status.${p.key}`), count(p.count), `${p.share}%`]),
        }}
      >
        <BarRows
          rows={funnel.map((p) => ({
            key: p.key,
            label: t(`leads.status.${p.key}`),
            value: p.count,
            valueText: `${count(p.count)} · ${p.share}%`,
            fill: funnelFill[p.key],
            onPress: () => onOpen({ kind: 'status', value: p.key }),
            hint: t('reports.dim.open'),
          }))}
        />
      </ChartCard>

      <ChartCard
        title={t('reports.response.title')}
        caption={t('reports.range.caption', { from: data.from, to: data.to })}
        table={{
          heads: [t('reports.response.tableBucket'), t('reports.col.leads')],
          rows: RESPONSE_BUCKETS.map((k) => [
            t(`reports.response.bucket.${k}`),
            count(data.response.buckets[k]),
          ]),
        }}
      >
        <View style={styles.figures}>
          <Figure label={t('reports.response.median')} value={minutes(data.response.medianMin)} />
          <Figure label={t('reports.response.p90')} value={minutes(data.response.p90Min)} />
        </View>
        <Text tone="muted">
          {data.response.replied === 0
            ? t('reports.response.captionNone')
            : data.response.replied === 1
              ? t('reports.response.captionOne')
              : t('reports.response.caption', { n: count(data.response.replied) })}
        </Text>
        <BarRows
          rows={RESPONSE_BUCKETS.map((k, i) => ({
            key: k,
            label: t(`reports.response.bucket.${k}`),
            value: data.response.buckets[k],
            valueText: count(data.response.buckets[k]),
            fill: i === 0 ? colors.accent : colors.quiet,
          }))}
        />
      </ChartCard>

      <ChartCard
        title={t('reports.platform.title')}
        caption={t('reports.platform.caption')}
        table={{
          heads: [t('reports.col.source'), t('reports.col.leads')],
          rows: platforms.map((r) => [
            r.kind === 'source'
              ? sourceName(r.source)
              : t('reports.platform.other', { n: r.sources }),
            count(r.count),
          ]),
        }}
      >
        <BarRows
          rows={platforms.map((r) => ({
            key: r.kind === 'source' ? r.source : 'other',
            label:
              r.kind === 'source'
                ? sourceName(r.source)
                : t('reports.platform.other', { n: r.sources }),
            value: r.count,
            valueText: count(r.count),
            fill: r === peakSource ? colors.accent : colors.quiet,
            leading: r.kind === 'source' ? <SourceMark source={r.source} size={20} /> : undefined,
            onPress:
              r.kind === 'source' ? () => onOpen({ kind: 'source', value: r.source }) : undefined,
            hint: r.kind === 'source' ? t('reports.dim.open') : undefined,
          }))}
        />
      </ChartCard>

      <ChartCard
        title={t('reports.hours.title')}
        caption={t('reports.hours.caption', { zone })}
        table={{
          heads: [t('reports.hours.tableHour'), t('reports.col.leads')],
          rows: data.byHour.map((n, h) => [hourLabel(h), count(n)]),
        }}
      >
        <ColumnChart
          values={data.byHour}
          label={`${t('reports.hours.title')}. ${hoursSummary(data.byHour)}`}
          axis={hourLabel}
          every={6}
        />
        <Text tone="muted">{t('reports.hours.hint')}</Text>
      </ChartCard>

      <ChartCard
        title={t('reports.weekday.title')}
        caption={t('reports.weekday.caption', { zone })}
        table={{
          heads: [t('reports.weekday.tableDay'), t('reports.col.leads')],
          rows: data.byWeekday.map((n, i) => [weekdayLabel(i), count(n)]),
        }}
      >
        <ColumnChart
          values={data.byWeekday}
          label={`${t('reports.weekday.title')}. ${weekdaySummary(data.byWeekday)}`}
          axis={weekdayLabel}
        />
        <Text tone="muted">{t('reports.weekday.hint')}</Text>
      </ChartCard>

      <View style={styles.dimHead}>
        <Text variant="section">{t('reports.dim.title')}</Text>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          accessibilityRole="tablist"
          accessibilityLabel={t('reports.dim.label')}
          contentContainerStyle={styles.chips}
        >
          {dims.map((d) => (
            <Chip
              key={d.key}
              label={t(`reports.dim.${d.key as DimKey}`)}
              selected={shown?.key === d.key}
              onPress={() => {
                reportsStore.setDim(d.key);
                setShowAll(false);
              }}
            />
          ))}
        </ScrollView>
        <View style={styles.sortRow}>
          <Text tone="muted">
            {t('reports.dim.total', {
              leads: t(data.totals.leads === 1 ? 'reports.leadsOne' : 'reports.leadsOther', {
                n: count(data.totals.leads),
              }),
            })}
          </Text>
          <SortButton column={t(`reports.col.${columnKey(sortKey)}`)} />
        </View>
      </View>
      {chunk(visible, columns.cards).map((rowItems) => (
        <GridRow
          key={rowItems[0]?.key}
          items={rowItems}
          columns={columns.cards}
          render={(row) => (
            <DimensionCard
              row={row}
              days={days}
              onOpen={row.open ? () => onOpen(row.open as DimOpen) : undefined}
            />
          )}
        />
      ))}
      {rows.length > TOP_ROWS ? (
        <Button
          label={showAll ? t('reports.dim.showLess') : t('reports.dim.showAll')}
          onPress={() => setShowAll((v) => !v)}
        />
      ) : null}
    </View>
  );
}

const columnKey = (key: DimSortKey) => (key === 'medianReply' ? 'medianReply' : key);
const previousLegend = (days: number) =>
  days === 1 ? t('reports.perDay.previousOne') : t('reports.perDay.previous', { days });

function Figure({ label, value }: { label: string; value: string }) {
  const styles = useStyles();
  return (
    <View accessible accessibilityLabel={`${label}: ${value}`} style={styles.figure}>
      <Text variant="numeral" numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Text>
      <Text variant="label" tone="muted">
        {label}
      </Text>
    </View>
  );
}

function SortButton({ column }: { column: string }) {
  const { colors } = useTheme();
  const styles = useStyles();
  const router = useRouter();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t('reports.dim.sortBy', { column })}
      onPress={() => router.push('/reports-sort')}
      style={styles.sort}
    >
      <Text tone="link" numberOfLines={1} style={styles.sortText}>
        {t('reports.dim.sortBy', { column })}
      </Text>
      <Icon name="down" size={16} color={colors.link} />
    </Pressable>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    headerButtons: { flexDirection: 'row', alignItems: 'center' },
    chips: { flexDirection: 'row', gap: space[2], paddingVertical: space[1] },
    sentence: { textTransform: 'none', letterSpacing: 0 },
    body: { gap: space[4] },
    dim: { opacity: 0.5 },
    grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space[3] },
    figures: { flexDirection: 'row', gap: space[6] },
    figure: { flexShrink: 1, gap: space[1] },
    dimHead: { gap: space[3] },
    sortRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: space[3],
    },
    sort: {
      minHeight: MIN_TARGET,
      flexDirection: 'row',
      alignItems: 'center',
      gap: space[1],
      flexShrink: 1,
    },
    sortText: { flexShrink: 1 },
    filterButton: {
      width: MIN_TARGET,
      height: MIN_TARGET,
      alignItems: 'center',
      justifyContent: 'center',
    },
    badge: {
      position: 'absolute',
      top: 4,
      end: 2,
      minWidth: 18,
      height: 18,
      borderRadius: 9,
      paddingHorizontal: 4,
      backgroundColor: colors.accent,
      alignItems: 'center',
      justifyContent: 'center',
    },
    badgeText: { fontSize: 11, lineHeight: 14, letterSpacing: 0 },
  }),
);
