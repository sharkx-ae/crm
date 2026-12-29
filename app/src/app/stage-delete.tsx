import { useLocalSearchParams, useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { Alert } from 'react-native';
import { SheetContent } from '../components/layout/sheet.tsx';
import { ClosedSheet } from '../components/stages/closed-sheet.tsx';
import { ErrorState } from '../components/states/error-state.tsx';
import { LoadingState } from '../components/states/loading-state.tsx';
import { Notice } from '../components/states/notice.tsx';
import { Button } from '../components/ui/button.tsx';
import { OptionRow } from '../components/ui/option-row.tsx';
import { Text } from '../components/ui/text.tsx';
import { useToast } from '../components/ui/toast.tsx';
import type { Stage } from '../contracts/pipeline.ts';
import { isSessionOver } from '../lib/api/error.ts';
import { stageStore } from '../lib/data/stage-store.ts';
import { useResource } from '../lib/data/use-resource.ts';
import { t } from '../lib/i18n/index.ts';
import { RequireRoute } from '../lib/nav/require-route.tsx';
import { useClose } from '../lib/nav/use-close.ts';
import { useStillOpen } from '../lib/nav/use-still-open.ts';
import { useOffline } from '../lib/net/use-offline.ts';
import { count } from '../lib/reports/numbers.ts';
import { useProject } from '../lib/session/project-context.tsx';
import { useSession } from '../lib/session/session-context.tsx';
import { fetchStages, stagesSaved } from '../lib/stages/actions.ts';
import {
  deletePlan,
  deleteRefusal,
  isGone,
  leadCountText,
  stageError,
} from '../lib/stages/stages.ts';

// Delete a stage (M17 S5). The stages and their lead counts are read again here: a stage with leads asks where they go
// before Delete works, and one that got its first lead meanwhile is refused by the api and asks then.
function DeleteSheet() {
  const { id, projectId } = useLocalSearchParams<{ id: string; projectId: string }>();
  const project = useProject();
  if (project.status !== 'ready' || project.project?.id !== projectId)
    return <ClosedSheet message="stages.closed" />;
  return <Delete projectId={projectId} id={id} />;
}

function Delete({ projectId, id }: { projectId: string; id: string }) {
  const close = useClose();
  const { api } = useSession();
  const fresh = useResource(`${projectId}|${id}`, () => fetchStages(api, projectId));
  const [required, setRequired] = useState(false);
  const cancel = <Button label={t('common.cancel')} onPress={close} />;

  if (fresh.status !== 'ready')
    return (
      <SheetContent title={t('stages.confirmDelete')} footer={cancel}>
        {fresh.status === 'loading' ? (
          <LoadingState rows={1} />
        ) : (
          <ErrorState error={fresh.error} onRetry={fresh.reload} />
        )}
      </SheetContent>
    );
  const stage = fresh.data.find((s) => s.id === id);
  if (!stage) return <ClosedSheet message="stages.gone" />;
  return (
    <Confirm
      projectId={projectId}
      stage={stage}
      stages={fresh.data}
      required={required}
      onRequired={() => {
        setRequired(true);
        void fresh.refresh();
      }}
    />
  );
}

function Confirm({
  projectId,
  stage,
  stages,
  required,
  onRequired,
}: {
  projectId: string;
  stage: Stage;
  stages: Stage[];
  required: boolean;
  onRequired: () => void;
}) {
  const router = useRouter();
  const close = useClose();
  const { api } = useSession();
  const toast = useToast();
  const offline = useOffline();
  const stillOpen = useStillOpen();
  const [chosen, setChosen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const plan = deletePlan(stages, stage.id, chosen, required);
  const title = t('stages.delete', { name: stage.name });
  const n = stage.leadCount;

  const confirm = async () => {
    if (sending.current || !plan.ready || offline) return;
    sending.current = true;
    setBusy(true);
    setError(null);
    try {
      const res = await api.deleteStage(projectId, stage.id, plan.moveTo);
      stageStore.write(projectId, () => res.stages);
      stagesSaved();
      toast(t('stages.deleted'));
      if (stillOpen()) router.back();
    } catch (e) {
      if (isSessionOver(e)) return; // the session changed meanwhile: nothing to tell the next person
      if (isGone(e)) {
        stagesSaved();
        toast(stageError(e), 'error');
        if (stillOpen()) router.back();
        return;
      }
      if (!stillOpen()) return Alert.alert(title, stageError(e));
      sending.current = false;
      setBusy(false);
      const refused = deleteRefusal(e, plan.moveTo);
      setError(refused.text);
      if (refused.ask) onRequired();
    }
  };

  let body = t('stages.deleteBody');
  if (plan.last) body = t('stages.last');
  else if (plan.asks)
    body =
      n === 0
        ? t('stages.moveRequired')
        : n === 1
          ? t('stages.deleteWithLeadsOne')
          : t('stages.deleteWithLeads', { n: count(n) });

  return (
    <SheetContent
      title={title}
      footer={
        <>
          {offline ? <Notice icon="offline" text={t('common.offlineSave')} /> : null}
          {error ? <Notice icon="alert" text={error} /> : null}
          <Button label={t('common.cancel')} disabled={busy} onPress={close} />
          <Button
            variant="danger"
            label={t('stages.confirmDelete')}
            loading={busy}
            disabled={offline || !plan.ready}
            onPress={() => void confirm()}
          />
        </>
      }
    >
      <Text>{body}</Text>
      {plan.asks ? (
        <>
          <Text variant="label" tone="muted">
            {t('stages.moveLabel')}
          </Text>
          {plan.targets.map((target) => (
            <OptionRow
              key={target.id}
              title={target.name}
              hint={leadCountText(target.leadCount)}
              selected={chosen === target.id}
              disabled={busy}
              onPress={() => {
                setChosen(target.id);
                setError(null);
              }}
            />
          ))}
        </>
      ) : null}
    </SheetContent>
  );
}

export default function StageDelete() {
  return (
    <RequireRoute path="/settings/stages">
      <DeleteSheet />
    </RequireRoute>
  );
}
