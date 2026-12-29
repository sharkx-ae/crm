import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, View } from 'react-native';
import type { UserSummary } from '../../contracts/auth.ts';
import { usersChanged } from '../../lib/data/signal.ts';
import { useKeptResource } from '../../lib/data/use-kept-resource.ts';
import { useRefreshOnReturn } from '../../lib/data/use-list-refresh.ts';
import { userStore } from '../../lib/data/user-store.ts';
import { t } from '../../lib/i18n/index.ts';
import { cardColumns, chunk } from '../../lib/layout/size-class.ts';
import { useSizeClass } from '../../lib/layout/use-size-class.ts';
import { useOffline } from '../../lib/net/use-offline.ts';
import { useSession } from '../../lib/session/session-context.tsx';
import { layout, space } from '../../theme/theme.ts';
import { useTheme } from '../../theme/theme-context.tsx';
import { contentColumn } from '../layout/column.ts';
import { GridRow } from '../layout/grid-row.tsx';
import { Screen } from '../layout/screen.tsx';
import { EmptyState } from '../states/empty-state.tsx';
import { ErrorState } from '../states/error-state.tsx';
import { LoadingState } from '../states/loading-state.tsx';
import { Notice } from '../states/notice.tsx';
import { OfflineBanner } from '../states/offline-banner.tsx';
import { Button } from '../ui/button.tsx';
import { Text } from '../ui/text.tsx';
import { UserCard } from './user-card.tsx';

/** So "Link expires in 3 hours" does not stay as it was when the screen was opened. */
function useMinuteClock() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(id);
  }, []);
  return now;
}

/**
 * The managers (`projectId` null) or one client project's users. The caller keys this by the project id, so a list of
 * one project is never shown under another.
 */
export function UserList({ projectId }: { projectId: string | null }) {
  const { colors } = useTheme();
  const router = useRouter();
  const { api } = useSession();
  const offline = useOffline();
  const { sizeClass } = useSizeClass();
  const columns = cardColumns(sizeClass);
  const now = useMinuteClock();
  const { state, reload, refresh } = useKeptResource(projectId ?? 'team', () =>
    api.users(projectId === null ? { kind: 'manager' } : { kind: 'client', projectId }),
  );
  useRefreshOnReturn(usersChanged.use(), refresh);
  // The sheets are closed when this list is in view: nobody stays held for a link to open.
  useFocusEffect(useCallback(() => userStore.clear(), []));
  const [pulling, setPulling] = useState(false);
  const users = state.status === 'ready' ? state.data.users : null;
  const rows = useMemo(() => chunk(users ?? [], columns), [users, columns]);
  const actions = useCallback(
    (user: UserSummary) => {
      userStore.set({ projectId, user });
      router.push('/user-actions');
    },
    [projectId, router],
  );
  const kind = projectId === null ? 'team' : 'client';

  return (
    <Screen
      edges={['bottom']}
      scroll={false}
      padded={false}
      header={<OfflineBanner />}
      footer={
        <>
          {offline ? <Notice icon="offline" text={t('common.offlineSave')} /> : null}
          <Button
            variant="primary"
            icon="plus"
            label={t(`users.${kind}.invite`)}
            disabled={offline}
            onPress={() =>
              router.push({
                pathname: '/user-invite',
                params: { kind: projectId === null ? 'manager' : 'client' },
              })
            }
          />
        </>
      }
    >
      <FlatList
        data={rows}
        keyExtractor={(row) => row[0]?.id ?? 'empty'}
        renderItem={({ item }) => (
          <GridRow
            items={item}
            columns={columns}
            render={(user) => <UserCard user={user} now={now} onActions={actions} />}
          />
        )}
        ItemSeparatorComponent={Gap}
        ListHeaderComponent={
          projectId === null ? (
            <View style={styles.head}>
              <Text tone="muted">{t('users.team.help')}</Text>
            </View>
          ) : undefined
        }
        ListEmptyComponent={
          state.status === 'loading' ? (
            <LoadingState rows={4} />
          ) : state.status === 'error' ? (
            <ErrorState error={state.error} onRetry={reload} />
          ) : (
            <EmptyState
              icon="leads"
              title={t(`users.${kind}.emptyTitle`)}
              body={t(`users.${kind}.emptyBody`)}
            />
          )
        }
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
        contentContainerStyle={[styles.content, contentColumn]}
      />
    </Screen>
  );
}

const Gap = () => <View style={{ height: layout.list }} />;

const styles = StyleSheet.create({
  content: { paddingHorizontal: space[4], paddingBottom: space[8] },
  head: { paddingBottom: space[3] },
});
