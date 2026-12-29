import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert } from 'react-native';
import { SheetContent } from '../components/layout/sheet.tsx';
import { Notice } from '../components/states/notice.tsx';
import { Button } from '../components/ui/button.tsx';
import { Text } from '../components/ui/text.tsx';
import { useToast } from '../components/ui/toast.tsx';
import { ApiError, isSessionOver } from '../lib/api/error.ts';
import { saveErrorMessage } from '../lib/api/error-message.ts';
import { personGone } from '../lib/contacts/gone.ts';
import { isolated, profileAfterDelete } from '../lib/contacts/view.ts';
import { contactStore, type DeleteTarget, useDeleteTarget } from '../lib/data/contact-store.ts';
import { t } from '../lib/i18n/index.ts';
import { onceAtATime } from '../lib/nav/once.ts';
import { RequireRoute } from '../lib/nav/require-route.tsx';
import { useClose } from '../lib/nav/use-close.ts';
import { useStillOpen } from '../lib/nav/use-still-open.ts';
import { useOffline } from '../lib/net/use-offline.ts';
import { useSession } from '../lib/session/session-context.tsx';
import type { ToastKind } from '../lib/ui/toast-kind.ts';

// Delete one person (M15 S4), with the web's words and Cancel first. Their leads, chats and tasks go with them, so every
// list that could show one asks again. A person who is already gone ends the same way, with its own sentence.
function DeleteSheet({ target }: { target: DeleteTarget }) {
  const router = useRouter();
  const close = useClose();
  const { api } = useSession();
  const toast = useToast();
  const offline = useOffline();
  const stillOpen = useStillOpen();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [once] = useState(onceAtATime);

  const done = (message: string, kind?: ToastKind) => {
    toast(message, kind);
    personGone(target.id);
    if (!stillOpen()) return; // swiped away while deleting: the profile decides for itself where to go
    // A company's profile stays open while someone is left in it.
    if (profileAfterDelete(target.people, target.id, target.id)) router.back();
    else router.dismissTo('/contacts');
  };

  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.deleteContact(target.id, target.projectId);
      done(t('contacts.toast.deleted'));
    } catch (e) {
      if (isSessionOver(e)) return; // the session changed meanwhile: nothing to tell the next person
      if (e instanceof ApiError && e.code === 'NOT_FOUND')
        return done(t('contacts.toast.gone'), 'error');
      // It may have worked with only the answer lost: the profile and the list ask again when they are next shown.
      contactStore.bump();
      if (!stillOpen())
        return Alert.alert(
          t('contacts.delete.title'),
          saveErrorMessage(e, t('contacts.delete.failed')),
        );
      setError(saveErrorMessage(e, t('contacts.delete.failed')));
      setBusy(false);
    }
  };

  return (
    <SheetContent
      title={t('contacts.delete.title')}
      compact
      footer={
        <>
          <Button label={t('contacts.delete.cancel')} disabled={busy} onPress={close} />
          <Button
            variant="danger"
            label={t('contacts.delete.confirm')}
            loading={busy}
            disabled={offline}
            onPress={() => void once(confirm)}
          />
        </>
      }
    >
      <Text>{t('contacts.delete.body', { name: isolated(target.name) })}</Text>
      {offline ? <Notice icon="offline" text={t('contacts.delete.offline')} /> : null}
      {error ? <Notice icon="alert" text={error} /> : null}
    </SheetContent>
  );
}

/** Nobody to ask about: opened by a link, or the client project changed under the sheet. */
function NobodySheet() {
  const close = useClose();
  return (
    <SheetContent
      title={t('contacts.toast.gone')}
      compact
      footer={<Button label={t('common.close')} onPress={close} />}
    >
      {null}
    </SheetContent>
  );
}

function Sheet() {
  const target = useDeleteTarget();
  return target ? <DeleteSheet target={target} /> : <NobodySheet />;
}

export default function ContactDelete() {
  return (
    <RequireRoute path="/contacts">
      <Sheet />
    </RequireRoute>
  );
}
