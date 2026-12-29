import { Stack, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { ConnectorCard } from '../../components/integrations/connector-card.tsx';
import { ProjectChip } from '../../components/layout/project-chip.tsx';
import { ProjectTitle } from '../../components/layout/project-title.tsx';
import { Screen } from '../../components/layout/screen.tsx';
import { EmptyState } from '../../components/states/empty-state.tsx';
import { ErrorState } from '../../components/states/error-state.tsx';
import { LoadingState } from '../../components/states/loading-state.tsx';
import { OfflineNotice } from '../../components/states/offline-banner.tsx';
import { useIntegrations } from '../../lib/data/integrations-store.ts';
import { useResource } from '../../lib/data/use-resource.ts';
import { timeAgo } from '../../lib/format/time-ago.ts';
import { t } from '../../lib/i18n/index.ts';
import { cardLine, orderCards } from '../../lib/integrations/cards.ts';
import { RequireRoute } from '../../lib/nav/require-route.tsx';
import { useOffline } from '../../lib/net/use-offline.ts';
import { useProject } from '../../lib/session/project-context.tsx';
import { useMe, useSession } from '../../lib/session/session-context.tsx';
import { layout } from '../../theme/theme.ts';

// Integrations for staff, Connectors for a client user (M16 S1, as on the web): one card per connector, in the web's
// order, with its health, its account and last lead, and the note in plain words. A card opens that connector.
export default function IntegrationsRoute() {
  return (
    <RequireRoute path="/integrations">
      <Title />
      <IntegrationsGate />
    </RequireRoute>
  );
}

// The role is read here, inside the guard: with an ended session the guard sends the person to sign-in first (M23-18).
function Title() {
  const role = useMe().role;
  return (
    <Stack.Screen
      options={{
        headerTitle: () => (
          <ProjectTitle
            title={t(
              role === 'client'
                ? 'integrations.title.connectors'
                : 'integrations.title.integrations',
            )}
          />
        ),
      }}
    />
  );
}

function IntegrationsGate() {
  const project = useProject();
  if (project.status === 'ready' && project.project) {
    return <Hub projectId={project.project.id} />;
  }
  return (
    <Screen edges={['bottom']}>
      {project.status === 'error' ? (
        <ErrorState error={project.error} onRetry={project.reload} />
      ) : project.status === 'ready' ? (
        <EmptyState
          icon="leads"
          title={t('leads.picker.noneTitle')}
          body={t('leads.picker.noneBody')}
        />
      ) : (
        <LoadingState rows={3} />
      )}
    </Screen>
  );
}

function Hub({ projectId }: { projectId: string }) {
  const router = useRouter();
  const { api } = useSession();
  const offline = useOffline();
  const { version } = useIntegrations();
  const data = useResource(projectId, () => api.integrations(projectId));
  const [refreshing, setRefreshing] = useState(false);
  const refresh = useCallback(async () => {
    setRefreshing(true);
    await data.refresh();
    setRefreshing(false);
  }, [data.refresh]);

  // Back from a sheet that took a connection apart: ask again, quietly.
  const seen = useRef(version);
  useEffect(() => {
    if (seen.current !== version) {
      seen.current = version;
      void data.refresh();
    }
  }, [version, data.refresh]);

  return (
    <Screen
      edges={['bottom']}
      onRefresh={refresh}
      refreshing={refreshing}
      header={
        <>
          <ProjectChip />
          {offline ? <OfflineNotice /> : null}
        </>
      }
    >
      {data.status === 'loading' ? <LoadingState rows={5} /> : null}
      {data.status === 'error' ? <ErrorState error={data.error} onRetry={data.reload} /> : null}
      {data.status === 'ready' ? (
        <View style={styles.list}>
          {orderCards(data.data.cards).map((card) => {
            // A connector that is not set up yet and cannot be connected is quiet and does not open.
            const off = !card.connectEnabled && card.status === 'not_connected';
            return (
              <ConnectorCard
                key={card.platform}
                platform={card.platform}
                name={t(`integrations.platform.${card.platform}`)}
                line={cardLine(card, timeAgo)}
                status={card.status}
                muted={off}
                onPress={
                  off
                    ? undefined
                    : () =>
                        router.push({
                          pathname: '/integrations/[platform]',
                          params: { platform: card.platform },
                        })
                }
                hint={t('integrations.hub.open', {
                  name: t(`integrations.platform.${card.platform}`),
                })}
              />
            );
          })}
        </View>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({ list: { gap: layout.list } });
