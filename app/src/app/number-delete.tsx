import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { NotFoundScreen } from '../components/layout/not-found.tsx';
import { SheetContent } from '../components/layout/sheet.tsx';
import { Notice } from '../components/states/notice.tsx';
import { Button } from '../components/ui/button.tsx';
import { Text } from '../components/ui/text.tsx';
import { useToast } from '../components/ui/toast.tsx';
import { contactStore } from '../lib/data/contact-store.ts';
import { inboxStore } from '../lib/data/inbox-store.ts';
import { integrationsStore } from '../lib/data/integrations-store.ts';
import { leadStore } from '../lib/data/lead-store.ts';
import { taskStore } from '../lib/data/task-store.ts';
import { useResource } from '../lib/data/use-resource.ts';
import { t } from '../lib/i18n/index.ts';
import { deleteSentence } from '../lib/integrations/cards.ts';
import { useWaNumber } from '../lib/integrations/use-wa-number.ts';
import { alertGone } from '../lib/nav/alert-gone.ts';
import { onceAtATime } from '../lib/nav/once.ts';
import { RequireRoute } from '../lib/nav/require-route.tsx';
import { saveThen } from '../lib/nav/save-then.ts';
import { useClose } from '../lib/nav/use-close.ts';
import { useStillOpen } from '../lib/nav/use-still-open.ts';
import { useOffline } from '../lib/net/use-offline.ts';
import { useMe, useSession } from '../lib/session/session-context.tsx';

// Delete a WhatsApp number with everything it brought (staff only, `contact.delete`). The counts load first; Delete stays
// off until they are on screen, so nobody confirms a number they have not read.
function DeleteSheet() {
  const { projectId, numberId } = useLocalSearchParams<{ projectId: string; numberId: string }>();
  const router = useRouter();
  const close = useClose();
  const stillOpen = useStillOpen();
  const { api } = useSession();
  const toast = useToast();
  const offline = useOffline();
  const counts = useResource(`${projectId}:${numberId}:counts`, () =>
    api.waNumberDeleteCounts(projectId, numberId),
  );
  // The number's label and digits are read by its id, never passed through the address (M23-13).
  const number = useWaNumber(projectId, numberId);
  const [once] = useState(onceAtATime); // a second tap before the screen is drawn again
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const confirm = async () => {
    if (busy || counts.status !== 'ready' || !number.ready) return;
    setBusy(true);
    setError(null);
    await saveThen({
      save: async () => {
        await api.deleteWaNumber(projectId, numberId);
        integrationsStore.bump();
        // Its chats and people are gone: no list may go on showing them (as after deleting a contact).
        inboxStore.clear();
        contactStore.bump();
        leadStore.clear();
        taskStore.clear();
        toast(t('integrations.whatsapp.delete.done'));
      },
      stillOpen,
      leave: () => router.back(),
      failed: t('integrations.whatsapp.delete.failed'),
      inSheet: setError,
      missing: (text) => {
        integrationsStore.bump();
        toast(text, 'error');
      },
      gone: alertGone(t('states.error.title')),
      end: () => setBusy(false),
    });
  };

  return (
    <SheetContent
      title={
        number.line
          ? t('integrations.whatsapp.delete.title', number.line)
          : t('integrations.whatsapp.delete.titleLoading')
      }
      footer={
        <>
          <Button
            label={t('integrations.whatsapp.delete.cancel')}
            disabled={busy}
            onPress={close}
          />
          <Button
            variant="danger"
            label={
              busy
                ? t('integrations.whatsapp.delete.working')
                : t('integrations.whatsapp.delete.confirm')
            }
            disabled={offline || busy || counts.status !== 'ready' || !number.ready}
            onPress={() => void once(confirm)}
          />
        </>
      }
    >
      {counts.status === 'loading' ? (
        // One line, lower than the sentences that replace it: the sheet only grows.
        <Text tone="muted" accessibilityLiveRegion="polite">
          {t('integrations.whatsapp.delete.counting')}
        </Text>
      ) : null}
      {counts.status === 'error' ? (
        <Notice icon="alert" text={t('integrations.whatsapp.delete.countsError')} />
      ) : null}
      {counts.status === 'ready' ? (
        <>
          <Text>{deleteSentence(counts.data)}</Text>
          <Text tone="muted">{t('integrations.whatsapp.delete.note')}</Text>
        </>
      ) : null}
      {number.problem ? <Notice icon="alert" text={t('integrations.whatsapp.numberGone')} /> : null}
      {offline ? <Notice icon="offline" text={t('integrations.offlineReason')} /> : null}
      {error ? <Notice icon="alert" text={error} /> : null}
    </SheetContent>
  );
}

export default function NumberDelete() {
  return (
    <RequireRoute path="/integrations">
      <StaffOnly />
    </RequireRoute>
  );
}

// Deleting a number is staff only (`contact.delete`): a client user who opens this link finds nothing. The role is read
// inside the guard, so a session that has ended goes to sign-in first (M23-18).
function StaffOnly() {
  const staff = useMe().role !== 'client';
  return staff ? <DeleteSheet /> : <NotFoundScreen />;
}
