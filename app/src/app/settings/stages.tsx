import { Stack, useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { ProjectGate } from '../../components/integrations/project-gate.tsx';
import { ProjectTitle } from '../../components/layout/project-title.tsx';
import { Screen } from '../../components/layout/screen.tsx';
import { StageRow } from '../../components/stages/stage-row.tsx';
import { EmptyState } from '../../components/states/empty-state.tsx';
import { ErrorState } from '../../components/states/error-state.tsx';
import { LoadingState } from '../../components/states/loading-state.tsx';
import { Notice } from '../../components/states/notice.tsx';
import { OfflineNotice } from '../../components/states/offline-banner.tsx';
import { Button } from '../../components/ui/button.tsx';
import { Text } from '../../components/ui/text.tsx';
import { useToast } from '../../components/ui/toast.tsx';
import { isSessionOver } from '../../lib/api/error.ts';
import { stagesChanged } from '../../lib/data/signal.ts';
import { stageStore, useStages } from '../../lib/data/stage-store.ts';
import { t } from '../../lib/i18n/index.ts';
import { RequireRoute } from '../../lib/nav/require-route.tsx';
import { useOffline } from '../../lib/net/use-offline.ts';
import { useSession } from '../../lib/session/session-context.tsx';
import { fetchStages } from '../../lib/stages/actions.ts';
import { STAGE_CAP } from '../../lib/stages/stages.ts';
import { layout } from '../../theme/theme.ts';

// The pipeline stages of the chosen client project (M17 S5): the web's Settings tab. Each row opens a menu sheet; there
// is no dragging in this version.
function Stages({ projectId }: { projectId: string }) {
  const router = useRouter();
  const { api } = useSession();
  const toast = useToast();
  const offline = useOffline();
  const list = useStages();
  const version = stagesChanged.use();
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    const mine = stageStore.begin(projectId);
    try {
      stageStore.loaded(mine, await fetchStages(api, projectId));
    } catch (error) {
      if (isSessionOver(error)) return;
      if (stageStore.failed(mine, error)) toast(t('states.error.refreshFailed'), 'error');
    }
  }, [api, projectId, toast]);

  // `list.life`: the store is emptied after this screen has asked (another client project), so it asks again.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `version` and `life` are the reload triggers
  useEffect(() => {
    void load();
  }, [load, version, list.life]);
  // Back from a sheet or from elsewhere: leads may have moved.
  const seen = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (seen.current) void load();
      seen.current = true;
    }, [load]),
  );

  const mine = list.projectId === projectId;
  const stages = mine ? list.stages : [];
  const ready = mine && list.status === 'ready';
  const full = stages.length >= STAGE_CAP;
  const add = () => router.push({ pathname: '/stage-edit', params: { projectId } });
  const menu = (id: string) =>
    router.push({ pathname: '/stage-actions', params: { id, projectId } });

  return (
    <Screen
      edges={['bottom']}
      header={offline ? <OfflineNotice /> : undefined}
      refreshing={refreshing}
      onRefresh={async () => {
        setRefreshing(true);
        await load();
        setRefreshing(false);
      }}
      footer={
        ready ? (
          <>
            {offline ? <Notice icon="offline" text={t('common.offlineSave')} /> : null}
            {full ? <Notice icon="info" text={t('stages.cap')} /> : null}
            <Button
              variant="primary"
              icon="plus"
              label={t('stages.addNew')}
              disabled={offline || full}
              onPress={add}
            />
          </>
        ) : undefined
      }
    >
      <Text tone="muted">{t('stages.pageHelp')}</Text>
      {mine && list.status === 'error' ? (
        <ErrorState
          error={list.error}
          onRetry={() => {
            stageStore.retry();
            void load();
          }}
        />
      ) : null}
      {!mine || list.status === 'loading' ? <LoadingState rows={4} /> : null}
      {ready && stages.length === 0 ? (
        <EmptyState icon="board" title={t('stages.emptyTitle')} body={t('stages.emptyBody')} />
      ) : null}
      {stages.length > 0 ? (
        <View style={styles.list}>
          {stages.map((stage, i) => (
            <StageRow
              key={stage.id}
              stage={stage}
              number={i + 1}
              disabled={list.moving}
              onMenu={menu}
            />
          ))}
        </View>
      ) : null}
    </Screen>
  );
}

export default function StagesRoute() {
  return (
    <RequireRoute path="/settings/stages">
      <Stack.Screen options={{ headerTitle: () => <ProjectTitle title={t('stages.title')} /> }} />
      <ProjectGate>{(projectId) => <Stages projectId={projectId} />}</ProjectGate>
    </RequireRoute>
  );
}

const styles = StyleSheet.create({ list: { gap: layout.list } });
