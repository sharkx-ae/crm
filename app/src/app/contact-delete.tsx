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
import { profileAfterDelete } from '../lib/contacts/view.ts';
import { contactStore, useDeleteTarget } from '../lib/data/contact-store.ts';
import { inboxStore } from '../lib/data/inbox-store.ts';
import { leadStore } from '../lib/data/lead-store.ts';
import { taskStore } from '../lib/data/task-store.ts';
import { t } from '../lib/i18n/index.ts';
import { RequireRoute } from '../lib/nav/require-route.tsx';
import { useStillOpen } from '../lib/nav/use-still-open.ts';
import { useOffline } from '../lib/net/use-offline.ts';
import { useSession } from '../lib/session/session-context.tsx';
import type { ToastKind } from '../lib/ui/toast-kind.ts';

// Delete one person (M15 S4), with the web's words and Cancel first. Their leads, chats and tasks go with them, so every
// list that could show one asks again. A person who is already gone ends the same way, with its own sentence.
function DeleteSheet() {
  const router = useRouter();
  const { api } = useSession();
  const toast = useToast();
  const offline = useOffline();
  const target = useDeleteTarget();
  const stillOpen = useStillOpen();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!target) return null;

  const done = (message: string, kind?: ToastKind) => {
    toast(message, kind);
    contactStore.deleted(target.id);
    leadStore.clear();
    inboxStore.clear();
    taskStore.clear();
    if (!stillOpen()) return; // swiped away while deleting: the profile decides for itself where to go
    // A company's profile stays open while someone is left in it.
    if (profileAfterDelete(target.people, target.id, target.id)) router.back();
    else router.dismissTo('/contacts');
  };

  const confirm = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await api.deleteContact(target.id, target.projectId);
      done(t('contacts.toast.deleted'));
    } catch (e) {
      if (isSessionOver(e)) return; // the session changed meanwhile: nothing to tell the next person
      if (e instanceof ApiError && e.code === 'NOT_FOUND')
        return done(t('contacts.toast.gone'), 'error');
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
          <Button
            label={t('contacts.delete.cancel')}
            disabled={busy}
            onPress={() => router.back()}
          />
          <Button
            variant="danger"
            label={t('contacts.delete.confirm')}
            loading={busy}
            disabled={offline}
            onPress={() => void confirm()}
          />
        </>
      }
    >
      <Text>{t('contacts.delete.body', { name: target.name })}</Text>
      {offline ? <Notice icon="offline" text={t('contacts.delete.offline')} /> : null}
      {error ? <Notice icon="alert" text={error} /> : null}
    </SheetContent>
  );
}

export default function ContactDelete() {
  return (
    <RequireRoute path="/contacts">
      <DeleteSheet />
    </RequireRoute>
  );
}
