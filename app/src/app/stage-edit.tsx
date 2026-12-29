import { useLocalSearchParams, useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { Alert } from 'react-native';
import { SheetContent } from '../components/layout/sheet.tsx';
import { ClosedSheet } from '../components/stages/closed-sheet.tsx';
import { Notice } from '../components/states/notice.tsx';
import { Button } from '../components/ui/button.tsx';
import { Text } from '../components/ui/text.tsx';
import { TextField } from '../components/ui/text-field.tsx';
import { useToast } from '../components/ui/toast.tsx';
import { isSessionOver } from '../lib/api/error.ts';
import { stageStore } from '../lib/data/stage-store.ts';
import { t } from '../lib/i18n/index.ts';
import { RequireRoute } from '../lib/nav/require-route.tsx';
import { useLeaveGuard } from '../lib/nav/use-leave-guard.ts';
import { useStillOpen } from '../lib/nav/use-still-open.ts';
import { useOffline } from '../lib/net/use-offline.ts';
import { useProject } from '../lib/session/project-context.tsx';
import { useSession } from '../lib/session/session-context.tsx';
import { stagesSaved } from '../lib/stages/actions.ts';
import { isGone, STAGE_NAME_MAX, stageError, stageReason } from '../lib/stages/stages.ts';

// Add a stage, or rename one (M17 S5). `id` = rename.
function EditSheet() {
  const { id, projectId } = useLocalSearchParams<{ id?: string; projectId: string }>();
  const project = useProject();
  // Read once: the list behind can be loaded again while the person types.
  const [was] = useState(() => stageStore.get().stages.find((s) => s.id === id)?.name ?? null);
  if (project.status !== 'ready' || project.project?.id !== projectId)
    return <ClosedSheet message="stages.closed" />;
  if (id && was === null) return <ClosedSheet message="stages.gone" />;
  return <EditForm projectId={projectId} id={id} was={was ?? ''} />;
}

function EditForm({ projectId, id, was }: { projectId: string; id?: string; was: string }) {
  const router = useRouter();
  const { api } = useSession();
  const toast = useToast();
  const offline = useOffline();
  const stillOpen = useStillOpen();
  const [name, setName] = useState(was);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const [taken, setTaken] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const next = name.trim();
  const changed = next !== was;
  const leave = useLeaveGuard(changed && name !== '');
  const valid = next.length > 0 && changed;
  const title = t(id ? 'stages.renameTitle' : 'stages.addNew');

  const save = async () => {
    if (sending.current || !valid || offline) return;
    sending.current = true;
    setBusy(true);
    setError(null);
    try {
      if (id) {
        const saved = await api.renameStage(projectId, id, next);
        stageStore.write(projectId, (all) => all.map((s) => (s.id === id ? saved : s)));
      } else {
        const saved = await api.addStage(projectId, next);
        stageStore.write(projectId, (all) => [...all, saved]);
      }
      stagesSaved();
      toast(t(id ? 'stages.renamed' : 'stages.added'));
      if (!stillOpen()) return;
      leave();
      router.back();
    } catch (e) {
      if (isSessionOver(e)) return; // the session changed meanwhile: nothing to tell the next person
      if (isGone(e)) {
        stagesSaved();
        toast(stageError(e), 'error');
        if (stillOpen()) {
          leave();
          router.back();
        }
        return;
      }
      if (!stillOpen()) return Alert.alert(title, stageError(e));
      sending.current = false;
      setBusy(false);
      if (stageReason(e) === 'name_taken') setTaken(true);
      else setError(stageError(e));
    }
  };

  return (
    <SheetContent
      title={title}
      footer={
        <>
          {offline ? <Notice icon="offline" text={t('common.offlineSave')} /> : null}
          {error ? <Notice icon="alert" text={error} /> : null}
          <Button
            variant="primary"
            label={
              id
                ? t(busy ? 'common.saving' : 'stages.renameSave')
                : t(busy ? 'stages.adding' : 'stages.add')
            }
            loading={busy}
            disabled={offline || !valid}
            onPress={() => void save()}
          />
        </>
      }
    >
      <TextField
        label={t('stages.name')}
        value={name}
        onChangeText={(v) => {
          setName(v);
          setTaken(false);
        }}
        maxLength={STAGE_NAME_MAX}
        editable={!busy}
        autoFocus
        returnKeyType="done"
        onSubmitEditing={() => void save()}
        error={taken ? t('stages.taken') : null}
      />
      <Text tone="muted">{t('stages.nameHint')}</Text>
    </SheetContent>
  );
}

export default function StageEdit() {
  return (
    <RequireRoute path="/settings/stages">
      <EditSheet />
    </RequireRoute>
  );
}
