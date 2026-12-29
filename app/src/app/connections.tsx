import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { ProjectIcon } from '../components/clients/project-icon.tsx';
import { ConnectorCard } from '../components/integrations/connector-card.tsx';
import { Screen } from '../components/layout/screen.tsx';
import { EmptyState } from '../components/states/empty-state.tsx';
import { ErrorState } from '../components/states/error-state.tsx';
import { LoadingState } from '../components/states/loading-state.tsx';
import { OfflineNotice } from '../components/states/offline-banner.tsx';
import { Chip } from '../components/ui/chip.tsx';
import { Segmented } from '../components/ui/segmented.tsx';
import { useToast } from '../components/ui/toast.tsx';
import { integrationsStore, useIntegrations } from '../lib/data/integrations-store.ts';
import { latestGate } from '../lib/data/latest-gate.ts';
import { useResource } from '../lib/data/use-resource.ts';
import { timeAgo } from '../lib/format/time-ago.ts';
import { t } from '../lib/i18n/index.ts';
import {
  cardLine,
  connectionFilterCount,
  filterConnections,
  NO_CONNECTION_FILTER,
  orderCards,
} from '../lib/integrations/cards.ts';
import { openConnection } from '../lib/integrations/open-connection.ts';
import { RequireRoute } from '../lib/nav/require-route.tsx';
import { useOffline } from '../lib/net/use-offline.ts';
import { useProject } from '../lib/session/project-context.tsx';
import { useSession } from '../lib/session/session-context.tsx';
import { layout, space } from '../theme/theme.ts';

// Connections (staff, M16 S1): every client project's connectors in one list, "Needs attention" first, with the web's
// filters (client project, connector, health). A row opens that connector inside its client project.
export default function ConnectionsRoute() {
  return (
    <RequireRoute path="/connections">
      <Connections />
    </RequireRoute>
  );
}

function Connections() {
  const router = useRouter();
  const { api } = useSession();
  const project = useProject();
  const offline = useOffline();
  const toast = useToast();
  const { version, attention, filter } = useIntegrations();
  const data = useResource(attention, () => api.connections(attention));
  const [refreshing, setRefreshing] = useState(false);
  const refresh = useCallback(async () => {
    setRefreshing(true);
    await data.refresh();
    setRefreshing(false);
  }, [data.refresh]);
  const seen = useRef(version);
  useEffect(() => {
    if (seen.current !== version) {
      seen.current = version;
      void data.refresh();
    }
  }, [version, data.refresh]);

  // A row has no icon of its own: it comes from the client project list (one made after sign-in shows initials).
  const options = project.status === 'ready' ? project.options : [];
  const active = connectionFilterCount(filter);
  const rows =
    data.status === 'ready'
      ? filterConnections(
          // The web's order inside each client project: its connectors in the hub order.
          orderCards(data.data.rows),
          filter,
        )
      : [];

  // The row's client project must be the chosen one before its connector opens: one made after sign-in is not in the
  // list yet, so the list is asked for again first. The connector screen gets the project's id (M23-17).
  // Only the latest tap may choose a project and open a screen, and none may once the person has left this screen.
  const taps = useRef(latestGate()).current;
  useFocusEffect(
    useCallback(
      () => () => {
        taps.next(); // leaving the screen ends every tap still waiting
      },
      [taps],
    ),
  );
  const open = (projectId: string, platform: string) => {
    if (project.status !== 'ready') return Promise.resolve();
    const mine = taps.next();
    return openConnection(
      { projectId, platform },
      {
        open: project.open,
        isCurrent: () => taps.isLatest(mine),
        push: (params) => router.push({ pathname: '/integrations/[platform]', params }),
        failed: () => toast(t('integrations.connections.openFailed'), 'error'),
      },
    );
  };

  return (
    <Screen
      edges={['bottom']}
      onRefresh={refresh}
      refreshing={refreshing}
      header={
        <>
          {offline ? <OfflineNotice /> : null}
          <Segmented
            segments={[
              { id: 'needs', label: t('integrations.connections.needs') },
              { id: 'all', label: t('integrations.connections.all') },
            ]}
            value={attention}
            onChange={(id) => integrationsStore.setAttention(id)}
          />
          <View style={styles.chips}>
            <Chip
              label={
                active > 0
                  ? `${t('integrations.connections.filters')} (${active})`
                  : t('integrations.connections.filters')
              }
              selected={active > 0}
              trailingIcon="filter"
              onPress={() => router.push('/connections-filters')}
            />
          </View>
        </>
      }
    >
      {data.status === 'loading' ? <LoadingState rows={5} /> : null}
      {data.status === 'error' ? <ErrorState error={data.error} onRetry={data.reload} /> : null}
      {data.status === 'ready' && rows.length === 0 ? (
        active > 0 ? (
          <EmptyState
            icon="search"
            title={t('integrations.connections.noMatch')}
            body=""
            actionLabel={t('integrations.connections.clear')}
            onAction={() => integrationsStore.setFilter(NO_CONNECTION_FILTER)}
          />
        ) : attention === 'needs' ? (
          <EmptyState
            icon="check"
            title={t('integrations.connections.empty')}
            body={t('integrations.connections.emptyBody')}
            actionLabel={t('integrations.connections.showAll')}
            onAction={() => integrationsStore.setAttention('all')}
          />
        ) : (
          <EmptyState icon="plug" title={t('integrations.connections.noMatch')} body="" />
        )
      ) : null}
      {rows.length > 0 ? (
        <View style={styles.list}>
          {rows.map((row) => (
            <ConnectorCard
              key={`${row.projectId}:${row.platform}`}
              platform={row.platform}
              name={row.projectName}
              projectPicture={
                <ProjectIcon
                  project={
                    options.find((o) => o.id === row.projectId) ?? {
                      id: row.projectId,
                      name: row.projectName,
                      hasFavicon: false,
                      faviconAt: null,
                    }
                  }
                  size={22}
                />
              }
              line={[t(`integrations.platform.${row.platform}`), cardLine(row, timeAgo)]
                .filter(Boolean)
                .join(' · ')}
              status={row.status}
              onPress={() => void open(row.projectId, row.platform)}
            />
          ))}
        </View>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', gap: space[2] },
  list: { gap: layout.list },
});
