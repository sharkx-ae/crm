import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert } from 'react-native';
import { SheetContent } from '../components/layout/sheet.tsx';
import { Notice } from '../components/states/notice.tsx';
import { Button } from '../components/ui/button.tsx';
import { Text } from '../components/ui/text.tsx';
import { useToast } from '../components/ui/toast.tsx';
import { GoneSheet } from '../components/users/gone-sheet.tsx';
import { type UserTarget, useUserStore } from '../lib/data/user-store.ts';
import { t } from '../lib/i18n/index.ts';
import { onceAtATime } from '../lib/nav/once.ts';
import { RequireRoute } from '../lib/nav/require-route.tsx';
import { useClose } from '../lib/nav/use-close.ts';
import { useStillOpen } from '../lib/nav/use-still-open.ts';
import { useOffline } from '../lib/net/use-offline.ts';
import { RequireSession } from '../lib/session/require-session.tsx';
import { useSession } from '../lib/session/session-context.tsx';
import { afterUserChange } from '../lib/users/changed.ts';
import { deleteTexts, disableBody, usersPath } from '../lib/users/view.ts';
import { userWrite } from '../lib/users/write.ts';

// Disable or delete one person (M17 S1, M19 S2), with the web's words and Cancel first. Which delete words are used
// depends on whether they are in another client project.
function ConfirmSheet({ target, kind }: { target: UserTarget; kind: 'disable' | 'delete' }) {
  const router = useRouter();
  const close = useClose();
  const { api } = useSession();
  const toast = useToast();
  const offline = useOffline();
  const stillOpen = useStillOpen();
  const [once] = useState(onceAtATime);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { user, projectId } = target;
  const del = deleteTexts(user.otherProjects);
  const title =
    kind === 'disable' ? t('users.disable.title', { name: user.name }) : t(`users.${del}.title`);

  const confirm = () =>
    once(async () => {
      setBusy(true);
      setError(null);
      await userWrite({
        kind: kind === 'disable' ? 'status' : 'delete',
        call: () =>
          kind === 'delete' && projectId !== null
            ? api.deleteClientUser(projectId, user.id)
            : api.setUserStatus(user.id, {
                status: 'disabled',
                projectId: projectId ?? undefined,
              }),
        done: () =>
          toast(
            kind === 'disable'
              ? t('users.toast.disabled', { name: user.name })
              : t(`users.${del}.done`),
          ),
        changed: () => afterUserChange(kind === 'disable' ? 'status' : 'delete'),
        stillOpen,
        leave: () => router.back(),
        inSheet: setError,
        tell: (text) => toast(text, 'error'),
        gone: (text) => Alert.alert(title, text),
      });
      if (stillOpen()) setBusy(false);
    });

  return (
    <SheetContent
      title={title}
      compact
      footer={
        <>
          <Button label={t('common.cancel')} disabled={busy} onPress={close} />
          <Button
            variant="danger"
            label={t(kind === 'disable' ? 'users.disable.confirm' : `users.${del}.confirm`)}
            loading={busy}
            disabled={offline}
            onPress={() => void confirm()}
          />
        </>
      }
    >
      {kind === 'disable' ? (
        <Text>{t(`users.${disableBody(user.otherProjects)}`)}</Text>
      ) : (
        <>
          <Text>{t(`users.${del}.body`, { name: user.name })}</Text>
          <Text tone="muted">{t(`users.${del}.keeps`)}</Text>
        </>
      )}
      {offline ? <Notice icon="offline" text={t('common.offlineSave')} /> : null}
      {error ? <Notice icon="alert" text={error} /> : null}
    </SheetContent>
  );
}

function Guarded() {
  const target = useUserStore();
  const { kind } = useLocalSearchParams<{ kind: string }>();
  // A manager cannot be deleted in the app.
  if (!target || (kind !== 'disable' && (kind !== 'delete' || target.projectId === null)))
    return <GoneSheet />;
  return (
    <RequireRoute path={usersPath(target.projectId)}>
      <ConfirmSheet key={target.user.id} target={target} kind={kind} />
    </RequireRoute>
  );
}

export default function UserConfirmRoute() {
  return (
    <RequireSession>
      <Guarded />
    </RequireSession>
  );
}
