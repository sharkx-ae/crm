import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { NotFoundScreen } from '../components/layout/not-found.tsx';
import { SheetContent } from '../components/layout/sheet.tsx';
import { LoadingState } from '../components/states/loading-state.tsx';
import { Notice } from '../components/states/notice.tsx';
import { Button } from '../components/ui/button.tsx';
import { Text } from '../components/ui/text.tsx';
import { useToast } from '../components/ui/toast.tsx';
import { errorMessage } from '../lib/api/error-message.ts';
import { integrationsStore } from '../lib/data/integrations-store.ts';
import { useResource } from '../lib/data/use-resource.ts';
import { t } from '../lib/i18n/index.ts';
import { deleteSentence } from '../lib/integrations/cards.ts';
import { RequireRoute } from '../lib/nav/require-route.tsx';
import { useOffline } from '../lib/net/use-offline.ts';
import { useMe, useSession } from '../lib/session/session-context.tsx';

// Delete a WhatsApp number with everything it brought (staff only, `contact.delete`). The counts load first; Delete stays
// off until they are on screen, so nobody confirms a number they have not read.
function DeleteSheet() {
  const { projectId, numberId, label, last4 } = useLocalSearchParams<{
    projectId: string;
    numberId: string;
    label: string;
    last4: string;
  }>();
  const router = useRouter();
  const { api } = useSession();
  const toast = useToast();
  const offline = useOffline();
  const counts = useResource(`${projectId}:${numberId}:counts`, () =>
    api.waNumberDeleteCounts(projectId, numberId),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const confirm = async () => {
    if (busy || counts.status !== 'ready') return;
    setBusy(true);
    setError(null);
    try {
      await api.deleteWaNumber(projectId, numberId);
      integrationsStore.bump();
      toast(t('integrations.whatsapp.delete.done'));
      router.back();
    } catch (e) {
      setError(errorMessage(e) || t('integrations.whatsapp.delete.failed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <SheetContent
      title={t('integrations.whatsapp.delete.title', { label: label || last4, last4 })}
      footer={
        <>
          <Button
            variant="danger"
            label={
              busy
                ? t('integrations.whatsapp.delete.working')
                : t('integrations.whatsapp.delete.confirm')
            }
            disabled={offline || busy || counts.status !== 'ready'}
            onPress={() => void confirm()}
          />
          <Button
            label={t('integrations.whatsapp.delete.cancel')}
            disabled={busy}
            onPress={() => router.back()}
          />
        </>
      }
    >
      {counts.status === 'loading' ? (
        <>
          <LoadingState rows={1} />
          <Text tone="muted">{t('integrations.whatsapp.delete.counting')}</Text>
        </>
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
