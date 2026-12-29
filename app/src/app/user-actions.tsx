import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert } from 'react-native';
import { SheetContent } from '../components/layout/sheet.tsx';
import { Notice } from '../components/states/notice.tsx';
import { Button } from '../components/ui/button.tsx';
import type { IconName } from '../components/ui/icon.tsx';
import { ListCard } from '../components/ui/list-row.tsx';
import { Text } from '../components/ui/text.tsx';
import { useToast } from '../components/ui/toast.tsx';
import { ActionRow } from '../components/users/action-row.tsx';
import { GoneSheet } from '../components/users/gone-sheet.tsx';
import { statusWords } from '../components/users/user-status.tsx';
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
import { type UserAction, userActions, usersPath } from '../lib/users/view.ts';
import { userWrite, type WriteKind } from '../lib/users/write.ts';

const ICONS: Record<UserAction, IconName> = {
  resend: 'mail',
  enable: 'lock',
  disable: 'lock',
  resetTour: 'refresh',
  delete: 'trash',
};

// What can be done with one person (M17 S1, M19 S2). Resend, Enable and Reset tour act at once; Delete, and Disable of a
// client user, ask first, as on the web.
function ActionsSheet({ target }: { target: UserTarget }) {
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
  const [now] = useState(() => Date.now());
  const words = statusWords(user, now);

  const write = (kind: WriteKind, call: () => Promise<unknown>, done: string) =>
    once(async () => {
      setBusy(true);
      setError(null);
      await userWrite({
        kind,
        call,
        done: () => toast(done),
        changed: () => afterUserChange(kind),
        stillOpen,
        leave: () => router.back(),
        inSheet: setError,
        tell: (text) => toast(text, 'error'),
        gone: (text) => Alert.alert(user.name, text),
      });
      if (stillOpen()) setBusy(false);
    });

  const confirm = (kind: 'disable' | 'delete') =>
    router.replace({ pathname: '/user-confirm', params: { kind } });

  const press: Record<UserAction, () => void> = {
    resend: () =>
      void write(
        'resend',
        () => api.resendInvite(user.id),
        t('users.toast.resent', { email: user.email }),
      ),
    enable: () =>
      void write(
        'status',
        () => api.setUserStatus(user.id, { status: 'active', projectId: projectId ?? undefined }),
        t('users.toast.enabled', { name: user.name }),
      ),
    // A manager is disabled at once, as the web's Team switch does.
    disable: () =>
      projectId === null
        ? void write(
            'status',
            () => api.setUserStatus(user.id, { status: 'disabled' }),
            t('users.toast.disabled', { name: user.name }),
          )
        : confirm('disable'),
    resetTour: () =>
      void write(
        'reset',
        () => api.resetTour(user.id),
        t('users.toast.tourReset', { name: user.name }),
      ),
    delete: () => confirm('delete'),
  };
  const writes = (a: UserAction) =>
    a === 'resend' || a === 'enable' || a === 'resetTour' || (a === 'disable' && !projectId);

  return (
    <SheetContent
      title={user.name}
      compact
      footer={<Button label={t('common.cancel')} onPress={close} />}
    >
      <Text tone="muted">
        {projectId === null ? user.email : [words.status, words.detail].filter(Boolean).join('. ')}
      </Text>
      {offline ? <Notice icon="offline" text={t('common.offlineSave')} /> : null}
      <ListCard>
        {userActions(user, projectId).map((action, i) => (
          <ActionRow
            key={action}
            first={i === 0}
            icon={ICONS[action]}
            title={t(`users.action.${action}`)}
            danger={action === 'delete'}
            disabled={busy || (offline && writes(action))}
            onPress={press[action]}
          />
        ))}
      </ListCard>
      {error ? <Notice icon="alert" text={error} /> : null}
    </SheetContent>
  );
}

// Guarded by the kind of person it acts on: a manager's sheet is the super admin's.
function Guarded() {
  const target = useUserStore();
  if (!target) return <GoneSheet />;
  return (
    <RequireRoute path={usersPath(target.projectId)}>
      <ActionsSheet key={target.user.id} target={target} />
    </RequireRoute>
  );
}

export default function UserActionsRoute() {
  return (
    <RequireSession>
      <Guarded />
    </RequireSession>
  );
}
