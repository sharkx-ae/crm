import { useLocalSearchParams, useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { Alert } from 'react-native';
import { SheetContent } from '../components/layout/sheet.tsx';
import { ActionRow } from '../components/stages/action-row.tsx';
import { ClosedSheet } from '../components/stages/closed-sheet.tsx';
import { Notice } from '../components/states/notice.tsx';
import { Button } from '../components/ui/button.tsx';
import { Text } from '../components/ui/text.tsx';
import { useToast } from '../components/ui/toast.tsx';
import { isSessionOver } from '../lib/api/error.ts';
import { useStages } from '../lib/data/stage-store.ts';
import { t } from '../lib/i18n/index.ts';
import { RequireRoute } from '../lib/nav/require-route.tsx';
import { useClose } from '../lib/nav/use-close.ts';
import { useStillOpen } from '../lib/nav/use-still-open.ts';
import { useOffline } from '../lib/net/use-offline.ts';
import { useProject } from '../lib/session/project-context.tsx';
import { useSession } from '../lib/session/session-context.tsx';
import { moveStage } from '../lib/stages/actions.ts';
import { isGone, movedOrder, stageError, stageReason } from '../lib/stages/stages.ts';

// What can be done with one stage (M17 S5). A move is sent from here, with the whole list, and the sheet stays until it
// has answered, so the next move starts from the new order.
function ActionsSheet() {
  const { id, projectId } = useLocalSearchParams<{ id: string; projectId: string }>();
  const router = useRouter();
  const close = useClose();
  const { api } = useSession();
  const project = useProject();
  const toast = useToast();
  const offline = useOffline();
  const stillOpen = useStillOpen();
  const list = useStages();
  const tapped = useRef(false);
  const [error, setError] = useState<string | null>(null);

  if (project.status !== 'ready' || project.project?.id !== projectId)
    return <ClosedSheet message="stages.closed" />;
  const stage = list.projectId === projectId ? list.stages.find((s) => s.id === id) : undefined;
  if (!stage) return <ClosedSheet message="stages.gone" />;

  const move = async (step: -1 | 1) => {
    if (tapped.current) return;
    tapped.current = true;
    setError(null);
    try {
      if ((await moveStage(api, projectId, id, step)) === 'moved') toast(t('stages.reordered'));
      if (stillOpen()) router.back();
    } catch (e) {
      if (isSessionOver(e)) return; // the session changed meanwhile: nothing to tell the next person
      // The list is not what this sheet showed: back to it, with the reason.
      if (stageReason(e) === 'stages' || isGone(e)) {
        toast(stageError(e), 'error');
        if (stillOpen()) router.back();
        return;
      }
      if (!stillOpen()) return Alert.alert(stage.name, stageError(e));
      tapped.current = false;
      setError(stageError(e));
    }
  };

  const still = (step: -1 | 1) =>
    offline || list.moving || movedOrder(list.stages, id, step) === null;

  return (
    <SheetContent
      title={stage.name}
      compact
      footer={<Button label={t('common.cancel')} onPress={close} />}
    >
      <ActionRow
        icon="edit"
        title={t('stages.renameAction')}
        disabled={list.moving}
        onPress={() => router.replace({ pathname: '/stage-edit', params: { id, projectId } })}
      />
      <ActionRow
        icon="up"
        title={t('stages.moveUp')}
        disabled={still(-1)}
        onPress={() => void move(-1)}
      />
      <ActionRow
        icon="down"
        title={t('stages.moveDown')}
        disabled={still(1)}
        onPress={() => void move(1)}
      />
      <ActionRow
        icon="trash"
        danger
        title={t('stages.deleteAction')}
        disabled={list.moving}
        onPress={() => router.replace({ pathname: '/stage-delete', params: { id, projectId } })}
      />
      {list.moving ? <Text tone="muted">{t('common.saving')}</Text> : null}
      {offline ? <Notice icon="offline" text={t('common.offlineSave')} /> : null}
      {error ? <Notice icon="alert" text={error} /> : null}
    </SheetContent>
  );
}

export default function StageActions() {
  return (
    <RequireRoute path="/settings/stages">
      <ActionsSheet />
    </RequireRoute>
  );
}
