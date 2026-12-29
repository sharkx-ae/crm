import { Stack, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, View } from 'react-native';
import { EntryCard } from '../components/audit/entry-card.tsx';
import { contentColumn } from '../components/layout/column.ts';
import { Screen } from '../components/layout/screen.tsx';
import { EmptyState } from '../components/states/empty-state.tsx';
import { ErrorState } from '../components/states/error-state.tsx';
import { LoadingState } from '../components/states/loading-state.tsx';
import { OfflineBanner } from '../components/states/offline-banner.tsx';
import { Button } from '../components/ui/button.tsx';
import { FilterButton } from '../components/ui/filter-button.tsx';
import { Text } from '../components/ui/text.tsx';
import type { PhoneAuditEntry } from '../contracts/audit.ts';
import { auditQueryFor, auditZone } from '../lib/audit/days.ts';
import { auditItems, filterCount } from '../lib/audit/present.ts';
import { auditStore, useAuditStore } from '../lib/data/audit-store.ts';
import { useCursorList } from '../lib/data/use-cursor-list.ts';
import { t } from '../lib/i18n/index.ts';
import { RequireRoute } from '../lib/nav/require-route.tsx';
import { useProject } from '../lib/session/project-context.tsx';
import { useSession } from '../lib/session/session-context.tsx';
import { layout, space } from '../theme/theme.ts';
import { useTheme } from '../theme/theme-context.tsx';

// The audit log (M19 S3): super admin only, read only, newest first, 50 at a time while scrolling.
function AuditLog() {
  const { colors } = useTheme();
  const { api } = useSession();
  const project = useProject();
  const filters = useAuditStore();
  const zone = auditZone(filters?.projectId, project.status === 'ready' ? project.options : []);
  const key = JSON.stringify(auditQueryFor(filters ?? {}, zone));

  const list = useCursorList<PhoneAuditEntry, null>(key, async (cursor) => {
    const res = await api.audit(auditQueryFor(filters ?? {}, zone, cursor));
    return { rows: res.entries, nextCursor: res.nextCursor, extra: null };
  });
  const { state } = list;
  // Rows of the filter the person has just left are never shown under the new one.
  const current = state.key === key;
  const items = useMemo(
    () => (current ? auditItems(state.rows, zone) : []),
    [current, state.rows, zone],
  );
  const [pulling, setPulling] = useState(false);

  let empty: React.ReactNode = null;
  if (!current || state.status === 'loading') empty = <LoadingState rows={6} />;
  else if (state.status === 'error')
    empty = <ErrorState error={state.error} onRetry={list.retry} />;
  else if (filterCount(filters) > 0)
    empty = (
      <EmptyState
        icon="search"
        title={t('audit.empty.matchTitle')}
        body={t('audit.empty.matchBody')}
        actionLabel={t('audit.clear')}
        onAction={() => auditStore.set(null)}
      />
    );
  else
    empty = (
      <EmptyState icon="list" title={t('audit.empty.noneTitle')} body={t('audit.empty.noneBody')} />
    );

  return (
    <Screen
      edges={['bottom']}
      scroll={false}
      padded={false}
      header={
        <Text tone="muted" style={styles.zone}>
          {t('audit.times', { zone })}
        </Text>
      }
    >
      <FlatList
        data={items}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) =>
          'day' in item ? (
            <Text variant="label" accessibilityRole="header" style={styles.day}>
              {item.day}
            </Text>
          ) : (
            <EntryCard entry={item.entry} time={item.time} />
          )
        }
        ItemSeparatorComponent={Gap}
        ListEmptyComponent={empty ?? undefined}
        ListFooterComponent={
          state.more === 'error' ? (
            <View style={styles.footer}>
              <Text tone="muted">{t('audit.loadMoreFailed')}</Text>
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
            refreshing={pulling}
            onRefresh={async () => {
              setPulling(true);
              await list.refresh();
              setPulling(false);
            }}
            tintColor={colors.accent}
            colors={[colors.accent]}
            progressBackgroundColor={colors.raised}
          />
        }
        contentContainerStyle={[styles.content, contentColumn]}
      />
    </Screen>
  );
}

const Gap = () => <View style={{ height: layout.list }} />;

function Filters() {
  const router = useRouter();
  const filters = useAuditStore();
  return (
    <FilterButton
      label={t('audit.filters')}
      count={filterCount(filters)}
      onPress={() => router.push('/audit-filters')}
    />
  );
}

export default function AuditRoute() {
  return (
    <RequireRoute path="/audit">
      <Stack.Screen options={{ title: t('audit.title'), headerRight: () => <Filters /> }} />
      <OfflineBanner />
      <AuditLog />
    </RequireRoute>
  );
}

const styles = StyleSheet.create({
  zone: { paddingTop: space[2], paddingHorizontal: layout.screen },
  content: { paddingHorizontal: space[4], paddingBottom: space[8] },
  day: { paddingTop: space[2] },
  footer: { gap: space[3], paddingVertical: space[4] },
});
