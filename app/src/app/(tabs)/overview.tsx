import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { DayBars } from '../../components/charts/day-bars.tsx';
import { GridRow } from '../../components/layout/grid-row.tsx';
import { ProjectChip } from '../../components/layout/project-chip.tsx';
import { ProjectGate } from '../../components/layout/project-screen.tsx';
import { Screen } from '../../components/layout/screen.tsx';
import { TabHeader } from '../../components/layout/tab-header.tsx';
import { LeadCard } from '../../components/leads/lead-card.tsx';
import {
  NeedsAttention,
  RecentLeads,
  SourcesPanel,
  StageSnapshot,
} from '../../components/overview/panels.tsx';
import { EmptyState } from '../../components/states/empty-state.tsx';
import { ErrorState } from '../../components/states/error-state.tsx';
import { LoadingState } from '../../components/states/loading-state.tsx';
import { Card } from '../../components/ui/card.tsx';
import { KpiGrid } from '../../components/ui/kpi-tile.tsx';
import { Section } from '../../components/ui/section.tsx';
import { Text } from '../../components/ui/text.tsx';
import type { LeadTab } from '../../contracts/leads.ts';
import { useLeadVersion } from '../../lib/data/lead-store.ts';
import { useLeadsQuery } from '../../lib/data/leads-query.tsx';
import { updatedStore } from '../../lib/data/updated-store.ts';
import { useResource } from '../../lib/data/use-resource.ts';
import { dayStats, plainDay } from '../../lib/format/overview-days.ts';
import { TAB_OF_STATUS } from '../../lib/format/overview-panels.ts';
import { overviewTiles } from '../../lib/format/overview-tiles.ts';
import { t } from '../../lib/i18n/index.ts';
import { cardColumns, chunk, kpiColumns } from '../../lib/layout/size-class.ts';
import { useSizeClass } from '../../lib/layout/use-size-class.ts';
import { onlyFilter } from '../../lib/leads/filters.ts';
import { useSession } from '../../lib/session/session-context.tsx';
import { layout } from '../../theme/theme.ts';

export default function OverviewTab() {
  return (
    <ProjectGate title={t('shell.tabs.overview')}>
      {({ projectId }) => <OverviewBody projectId={projectId} />}
    </ProjectGate>
  );
}

function OverviewBody({ projectId }: { projectId: string }) {
  const router = useRouter();
  const { api } = useSession();
  const { set } = useLeadsQuery();
  const data = useResource(projectId, async () => {
    const asked = updatedStore.generation(); // an answer asked for before a sign-out is not written down
    const answer = await api.overview(projectId);
    updatedStore.learn(projectId, asked); // Settings says when the numbers last arrived (M24 S4)
    return answer;
  });
  const [refreshing, setRefreshing] = useState(false);
  const refresh = useCallback(async () => {
    setRefreshing(true);
    await data.refresh();
    setRefreshing(false);
  }, [data.refresh]);

  // A lead was marked, moved or deleted elsewhere in the app: the numbers and the recent leads follow, quietly.
  const version = useLeadVersion();
  const seen = useRef(version);
  useFocusEffect(
    useCallback(() => {
      if (seen.current !== version) {
        seen.current = version;
        void data.refresh();
      }
    }, [version, data.refresh]),
  );

  const { sizeClass } = useSizeClass();
  const tileColumns = kpiColumns(sizeClass);
  const cardCols = cardColumns(sizeClass);

  // A panel that points at leads sets the Leads tab, then shows it: the list opens already filtered.
  const openLeads = (tab: LeadTab) => {
    set(onlyFilter({ tab })); // only this filter: an old search or owner would make the list differ from the number
    router.navigate('/leads');
  };

  const ready = data.status === 'ready' ? data.data : null;
  const values = ready?.perDay.map((d) => d.count) ?? [];
  const stats = dayStats(ready?.perDay ?? []);

  // A tap on a source opens Leads filtered by it.
  const openSource = (source: string) => {
    set(onlyFilter({ source }));
    router.navigate('/leads');
  };

  return (
    <Screen
      onRefresh={refresh}
      refreshing={refreshing}
      header={
        <>
          <TabHeader title={t('shell.tabs.overview')} />
          <ProjectChip />
        </>
      }
    >
      {data.status === 'loading' ? <LoadingState rows={3} /> : null}
      {data.status === 'error' ? <ErrorState error={data.error} onRetry={data.reload} /> : null}
      {ready && ready.kpis.leads30 === 0 && values.every((v) => v === 0) ? (
        <EmptyState
          icon="overview"
          title={t('overview.emptyTitle')}
          body={t('overview.emptyBody')}
        />
      ) : null}
      {ready && (ready.kpis.leads30 > 0 || values.some((v) => v > 0)) ? (
        <>
          <KpiGrid tiles={overviewTiles(ready)} columns={tileColumns} />
          {ready.view === 'staff' ? (
            <NeedsAttention
              data={ready}
              onSlowReplies={() => openLeads('unreviewed')}
              onOverdueTasks={() => router.navigate('/tasks')}
            />
          ) : null}
          <Card>
            <Text variant="label" tone="muted">
              {t('overview.chart.title')}
            </Text>
            <DayBars
              values={values}
              label={[
                t('overview.chart.summary', { total: stats.total, perDay: stats.perDay }),
                stats.best
                  ? t('overview.chart.best', {
                      day: plainDay(stats.best.date),
                      n: stats.best.count,
                    })
                  : null,
              ]
                .filter(Boolean)
                .join(' ')}
            />
            <View style={styles.summary}>
              {/* The chart above already says both sentences to a screen reader: not twice */}
              <Text tone="muted" importantForAccessibility="no" accessibilityElementsHidden>
                {t('overview.chart.summary', { total: stats.total, perDay: stats.perDay })}
              </Text>
              {stats.best ? (
                <Text
                  variant="label"
                  tone="muted"
                  importantForAccessibility="no"
                  accessibilityElementsHidden
                >
                  {t('overview.chart.best', {
                    day: plainDay(stats.best.date),
                    n: stats.best.count,
                  })}
                </Text>
              ) : null}
            </View>
          </Card>
          {ready.view === 'client' && ready.waiting.length > 0 ? (
            <Section title={t('overview.waitingTitle')} variant="section">
              {chunk(ready.waiting.slice(0, 5), cardCols).map((rowItems) => (
                <GridRow
                  key={rowItems[0]?.id}
                  items={rowItems}
                  columns={cardCols}
                  render={(row) => (
                    <LeadCard
                      forClient
                      row={row}
                      onPress={() =>
                        router.push({ pathname: '/lead/[id]', params: { id: row.id, projectId } })
                      }
                    />
                  )}
                />
              ))}
            </Section>
          ) : null}
          <StageSnapshot
            by={ready.byStatus}
            onOpen={(status) => openLeads(TAB_OF_STATUS[status])}
          />
          <SourcesPanel quality={ready.sourceQuality} onOpen={openSource} />
          <RecentLeads
            rows={ready.recent}
            onOpen={(id) => router.push({ pathname: '/lead/[id]', params: { id, projectId } })}
            onAll={() => openLeads('all')}
          />
        </>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  // The two sentences under the chart belong together (M24 S2).
  summary: { gap: layout.line },
});
