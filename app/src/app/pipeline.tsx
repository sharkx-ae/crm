import { Stack, useRouter } from 'expo-router';
import { useCallback, useMemo } from 'react';
import {
  FlatList,
  I18nManager,
  PanResponder,
  RefreshControl,
  StyleSheet,
  View,
} from 'react-native';
import { contentColumn } from '../components/layout/column.ts';
import { GridRow } from '../components/layout/grid-row.tsx';
import { ProjectBody } from '../components/layout/project-body.tsx';
import { ProjectTitle } from '../components/layout/project-title.tsx';
import { Screen } from '../components/layout/screen.tsx';
import { LeadCard } from '../components/leads/lead-card.tsx';
import { StageChips } from '../components/pipeline/stage-chips.tsx';
import { EmptyState } from '../components/states/empty-state.tsx';
import { ErrorState } from '../components/states/error-state.tsx';
import { LoadingState } from '../components/states/loading-state.tsx';
import { Notice } from '../components/states/notice.tsx';
import { OfflineBanner } from '../components/states/offline-banner.tsx';
import { Button } from '../components/ui/button.tsx';
import { FilterButton } from '../components/ui/filter-button.tsx';
import { Text } from '../components/ui/text.tsx';
import type { BoardCard } from '../contracts/pipeline.ts';
import { pipelineStore, usePipeline } from '../lib/data/pipeline-store.ts';
import { useBoard } from '../lib/data/use-board.ts';
import { t } from '../lib/i18n/index.ts';
import { cardColumns, chunk } from '../lib/layout/size-class.ts';
import { useSizeClass } from '../lib/layout/use-size-class.ts';
import { RequireRoute } from '../lib/nav/require-route.tsx';
import {
  boardFilterCount,
  boardTotal,
  NO_BOARD_FILTERS,
  neighbourStage,
  swipeStep,
} from '../lib/pipeline/board.ts';
import { count } from '../lib/reports/numbers.ts';
import { layout, space } from '../theme/theme.ts';
import { useTheme } from '../theme/theme-context.tsx';

// Pipeline (M14 S2, S3): one stage at a time, staff only. Chips choose the stage, a sideways swipe goes to the next one.
// The api sends the newest 50 leads of a stage; the end of the list says how many more there are.
function PipelineBoard({ projectId }: { projectId: string }) {
  const { colors } = useTheme();
  const router = useRouter();
  const { state, refresh, refreshing } = useBoard(projectId);
  const { board, stageId, notice, filters } = state;
  const { sizeClass } = useSizeClass();
  const columns = cardColumns(sizeClass);
  const column = board?.columns.find((c) => c.stage.id === stageId);
  const rows = useMemo(() => chunk(column?.cards ?? [], columns), [column, columns]);
  const more = column ? column.total - column.cards.length : 0;

  const swipe = useMemo(
    () =>
      PanResponder.create({
        // Only a mostly sideways drag is ours: scrolling and taps go through untouched.
        onMoveShouldSetPanResponderCapture: (_e, g) =>
          Math.abs(g.dx) > 16 && Math.abs(g.dx) > Math.abs(g.dy) * 2,
        onPanResponderRelease: (_e, g) => {
          const step = swipeStep(g.dx, g.vx, I18nManager.isRTL);
          const now = pipelineStore.get();
          const next = step && now.board ? neighbourStage(now.board, now.stageId, step) : null;
          if (next) pipelineStore.show(next);
        },
      }),
    [],
  );

  const open = useCallback(
    (id: string) =>
      router.push({ pathname: '/lead/[id]', params: { id, projectId, from: 'pipeline' } }),
    [router, projectId],
  );
  const move = useCallback(
    (id: string) => router.push({ pathname: '/pipeline-move', params: { id, projectId } }),
    [router, projectId],
  );

  const hasLeads = board !== null && boardTotal(board) > 0;
  let empty: React.ReactNode = null;
  if (state.status === 'loading') empty = <LoadingState rows={4} />;
  else if (state.status === 'error')
    empty = <ErrorState error={state.error} onRetry={pipelineStore.retry} />;
  else if (hasLeads)
    empty = (
      <EmptyState
        icon="board"
        title={t('pipeline.empty.stageTitle')}
        body={t('pipeline.empty.stageBody')}
      />
    );
  else if (boardFilterCount(filters) > 0)
    empty = (
      <EmptyState
        icon="search"
        title={t('pipeline.empty.matchTitle')}
        body={t('pipeline.empty.matchBody')}
        actionLabel={t('pipeline.filters.clear')}
        onAction={() => pipelineStore.setFilters(NO_BOARD_FILTERS)}
      />
    );
  else
    empty = (
      <EmptyState
        icon="board"
        title={t('pipeline.empty.boardTitle')}
        body={t('pipeline.empty.boardBody')}
      />
    );

  return (
    <Screen
      edges={['bottom']}
      scroll={false}
      padded={false}
      header={
        hasLeads || notice ? (
          <View style={styles.head}>
            {hasLeads ? (
              <StageChips
                columns={board.columns}
                selected={stageId}
                onSelect={pipelineStore.show}
              />
            ) : null}
            {notice ? (
              <View style={styles.notice}>
                <Notice icon="alert" text={notice.text} />
              </View>
            ) : null}
          </View>
        ) : undefined
      }
    >
      <View style={styles.flex} {...swipe.panHandlers}>
        <FlatList
          key={stageId ?? 'none'}
          data={rows}
          keyExtractor={(row) => row[0]?.id ?? 'empty'}
          renderItem={({ item }) => (
            <GridRow
              items={item}
              columns={columns}
              render={(card) => <PipelineCard card={card} onOpen={open} onMove={move} />}
            />
          )}
          ItemSeparatorComponent={Gap}
          ListEmptyComponent={empty ?? undefined}
          ListFooterComponent={
            more > 0 && rows.length > 0 ? (
              <Text tone="muted" style={styles.more}>
                {t('pipeline.more', { n: count(more) })}
              </Text>
            ) : undefined
          }
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => void refresh()}
              tintColor={colors.accent}
              colors={[colors.accent]}
              progressBackgroundColor={colors.raised}
            />
          }
          initialNumToRender={6}
          windowSize={7}
          contentContainerStyle={[styles.content, contentColumn]}
        />
      </View>
    </Screen>
  );
}

function PipelineCard({
  card,
  onOpen,
  onMove,
}: {
  card: BoardCard;
  onOpen: (id: string) => void;
  onMove: (id: string) => void;
}) {
  return (
    <LeadCard
      // The board sends the owner's name only; the web colours the initials by it too.
      row={{ ...card, answers: {}, ownerId: card.ownerName }}
      onPress={(row) => onOpen(row.id)}
      action={
        <Button
          icon="move"
          label={t('pipeline.moveTo')}
          accessibilityLabel={t('pipeline.moveLead', {
            name: card.name ?? t('leads.detail.unnamed'),
          })}
          onPress={() => onMove(card.id)}
        />
      }
    />
  );
}

const Gap = () => <View style={{ height: layout.list }} />;

function Filters() {
  const router = useRouter();
  const { filters } = usePipeline();
  return (
    <FilterButton
      label={t('pipeline.filters.title')}
      count={boardFilterCount(filters)}
      onPress={() => router.push('/pipeline-filters')}
    />
  );
}

export default function Pipeline() {
  return (
    <RequireRoute path="/pipeline">
      <Stack.Screen
        options={{
          headerTitle: () => <ProjectTitle title={t('pipeline.title')} />,
          headerRight: () => <Filters />,
        }}
      />
      <OfflineBanner />
      <ProjectBody>{({ projectId }) => <PipelineBoard projectId={projectId} />}</ProjectBody>
    </RequireRoute>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  head: { gap: space[3], paddingTop: space[2] },
  notice: { paddingHorizontal: space[4] },
  content: { paddingHorizontal: space[4], paddingBottom: space[8] },
  more: { textAlign: 'center', paddingVertical: space[4] },
});
