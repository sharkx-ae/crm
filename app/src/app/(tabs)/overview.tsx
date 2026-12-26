import { useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Sparkline } from '../../components/charts/sparkline.tsx';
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
import { KpiTile } from '../../components/ui/kpi-tile.tsx';
import { Text } from '../../components/ui/text.tsx';
import type { LeadTab } from '../../contracts/leads.ts';
import { useLeadsQuery } from '../../lib/data/leads-query.tsx';
import { useResource } from '../../lib/data/use-resource.ts';
import { TAB_OF_STATUS } from '../../lib/format/overview-panels.ts';
import { overviewTiles } from '../../lib/format/overview-tiles.ts';
import { t } from '../../lib/i18n/index.ts';
import { cardColumns, chunk, kpiColumns } from '../../lib/layout/size-class.ts';
import { useSizeClass } from '../../lib/layout/use-size-class.ts';
import { useSession } from '../../lib/session/session-context.tsx';
import { space } from '../../theme/theme.ts';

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
  const data = useResource(projectId, () => api.overview(projectId));
  const [refreshing, setRefreshing] = useState(false);
  const refresh = useCallback(async () => {
    setRefreshing(true);
    await data.refresh();
    setRefreshing(false);
  }, [data.refresh]);

  const { sizeClass } = useSizeClass();
  const tileColumns = kpiColumns(sizeClass);
  const cardCols = cardColumns(sizeClass);

  // A panel that points at leads sets the Leads tab, then shows it: the list opens already filtered.
  const openLeads = (tab: LeadTab) => {
    set({ tab });
    router.navigate('/leads');
  };

  const ready = data.status === 'ready' ? data.data : null;
  const values = ready?.perDay.map((d) => d.count) ?? [];
  const total = values.reduce((a, b) => a + b, 0);

  return (
    <Screen onRefresh={refresh} refreshing={refreshing}>
      <TabHeader title={t('shell.tabs.overview')} />
      <ProjectChip />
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
          <View style={styles.grid}>
            {overviewTiles(ready).map((tile) => (
              <KpiTile key={tile.key} label={tile.label} value={tile.value} columns={tileColumns} />
            ))}
          </View>
          {ready.view === 'staff' ? (
            <NeedsAttention
              data={ready}
              onSlowReplies={() => openLeads('unreviewed')}
              onOverdueTasks={() => router.navigate('/tasks')}
            />
          ) : null}
          <Card style={styles.chart}>
            <Text variant="label" tone="muted">
              {t('overview.chart.title')}
            </Text>
            <Sparkline
              values={values}
              label={t('overview.chart.summary', { total, max: Math.max(0, ...values) })}
            />
          </Card>
          {ready.view === 'client' && ready.waiting.length > 0 ? (
            <View style={styles.waiting}>
              <Text variant="section">{t('overview.waitingTitle')}</Text>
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
            </View>
          ) : null}
          <StageSnapshot
            by={ready.byStatus}
            onOpen={(status) => openLeads(TAB_OF_STATUS[status])}
          />
          <SourcesPanel quality={ready.sourceQuality} />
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
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space[3] },
  chart: { gap: space[2] },
  waiting: { gap: space[3] },
});
