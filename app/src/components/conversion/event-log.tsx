import { useRouter } from 'expo-router';
import { useCallback, useMemo } from 'react';
import { FlatList, RefreshControl, StyleSheet, View } from 'react-native';
import { errorMessage } from '../../lib/api/error-message.ts';
import { type StateFilter, stateQuery } from '../../lib/conversion/log.ts';
import { useCursorList } from '../../lib/data/use-cursor-list.ts';
import { t } from '../../lib/i18n/index.ts';
import { cardColumns, chunk } from '../../lib/layout/size-class.ts';
import { useSizeClass } from '../../lib/layout/use-size-class.ts';
import { useSession } from '../../lib/session/session-context.tsx';
import { layout, space } from '../../theme/theme.ts';
import { useTheme } from '../../theme/theme-context.tsx';
import { contentColumn } from '../layout/column.ts';
import { GridRow } from '../layout/grid-row.tsx';
import { EmptyState } from '../states/empty-state.tsx';
import { ErrorState } from '../states/error-state.tsx';
import { LoadingState } from '../states/loading-state.tsx';
import { Button } from '../ui/button.tsx';
import { Text } from '../ui/text.tsx';
import { EventCard } from './event-card.tsx';

/**
 * The log of one client project and one filter, 50 at a time, newest first. The caller keys it by both (`logKey`), so a
 * late answer of another chip or project has no list left to land in.
 */
export function EventLog({
  projectId,
  timeZone,
  filter,
}: {
  projectId: string;
  timeZone: string;
  filter: StateFilter;
}) {
  const { colors } = useTheme();
  const router = useRouter();
  const { api } = useSession();
  const { sizeClass } = useSizeClass();
  const columns = cardColumns(sizeClass);
  const list = useCursorList(filter, async (cursor) => {
    const page = await api.conversionEvents(projectId, { state: stateQuery(filter), cursor });
    return { rows: page.items, nextCursor: page.nextCursor, extra: null };
  });
  const { state } = list;
  const rows = useMemo(() => chunk(state.rows, columns), [state.rows, columns]);
  const open = useCallback(
    (id: string) => router.push({ pathname: '/lead/[id]', params: { id, projectId } }),
    [router, projectId],
  );

  let empty: React.ReactNode = null;
  if (state.status === 'loading') empty = <LoadingState rows={4} />;
  else if (state.status === 'error')
    empty = <ErrorState error={state.error} onRetry={list.retry} />;
  else
    empty = (
      <EmptyState
        icon="inbox"
        title={t('conversion.emptyTitle')}
        body={t(filter === 'all' ? 'conversion.emptyBody' : 'conversion.emptyFiltered')}
      />
    );

  return (
    <FlatList
      data={rows}
      keyExtractor={(row) => row[0]?.id ?? 'empty'}
      renderItem={({ item }) => (
        <GridRow
          items={item}
          columns={columns}
          render={(row) => <EventCard row={row} timeZone={timeZone} onOpen={open} />}
        />
      )}
      ItemSeparatorComponent={Gap}
      ListHeaderComponent={<Text tone="muted">{t('conversion.help')}</Text>}
      ListHeaderComponentStyle={styles.header}
      ListEmptyComponent={empty}
      ListFooterComponent={
        state.rows.length > 0 ? (
          <View style={styles.footer}>
            {state.more === 'loading' ? <LoadingState rows={1} /> : null}
            {state.more === 'error' ? (
              <>
                <Text tone="muted" style={styles.center}>
                  {errorMessage(state.error)}
                </Text>
                <Button label={t('common.retry')} onPress={list.retry} />
              </>
            ) : null}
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
      contentContainerStyle={[styles.content, contentColumn]}
    />
  );
}

const Gap = () => <View style={{ height: layout.list }} />;

const styles = StyleSheet.create({
  content: { padding: space[4], paddingBottom: space[8] },
  header: { marginBottom: space[3] },
  footer: { gap: space[2], paddingTop: space[4] },
  center: { textAlign: 'center' },
});
