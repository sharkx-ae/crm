import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { SheetContent } from '../components/layout/sheet.tsx';
import { Notice } from '../components/states/notice.tsx';
import { Button } from '../components/ui/button.tsx';
import { Text } from '../components/ui/text.tsx';
import { useToast } from '../components/ui/toast.tsx';
import { t } from '../lib/i18n/index.ts';
import { newFormKey } from '../lib/integrations/new-form-key.ts';
import { alertGone } from '../lib/nav/alert-gone.ts';
import { onceAtATime } from '../lib/nav/once.ts';
import { RequireRoute } from '../lib/nav/require-route.tsx';
import { saveThen } from '../lib/nav/save-then.ts';
import { useClose } from '../lib/nav/use-close.ts';
import { useStillOpen } from '../lib/nav/use-still-open.ts';
import { useOffline } from '../lib/net/use-offline.ts';
import { useSession } from '../lib/session/session-context.tsx';

// New form key (M16 S4): asks first, and says the script on the site must be replaced. The sheet stays open on a failure.
function KeySheet() {
  const { projectId } = useLocalSearchParams<{ projectId: string }>();
  const router = useRouter();
  const close = useClose();
  const stillOpen = useStillOpen();
  const { api } = useSession();
  const toast = useToast();
  const offline = useOffline();
  const [once] = useState(onceAtATime); // a second tap before the screen is drawn again
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const confirm = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    await saveThen({
      save: async () => {
        newFormKey.tell(projectId, await api.rotateFormKey(projectId)); // the form screen shows the new script
        toast(t('integrations.snippet.rotated'));
      },
      stillOpen,
      leave: () => router.back(),
      failed: t('integrations.snippet.rotateFailed'),
      inSheet: setError,
      missing: (text) => {
        toast(text, 'error');
      },
      gone: alertGone(t('states.error.title')),
      end: () => setBusy(false),
    });
  };

  return (
    <SheetContent
      title={t('integrations.snippet.rotateTitle')}
      compact
      footer={
        <>
          <Button label={t('integrations.snippet.rotateCancel')} disabled={busy} onPress={close} />
          <Button
            variant="danger"
            label={
              busy ? t('integrations.snippet.rotating') : t('integrations.snippet.rotateConfirm')
            }
            disabled={offline || busy}
            onPress={() => void once(confirm)}
          />
        </>
      }
    >
      <Text tone="muted">{t('integrations.snippet.rotateBody')}</Text>
      {offline ? <Notice icon="offline" text={t('integrations.offlineReason')} /> : null}
      {error ? <Notice icon="alert" text={error} /> : null}
    </SheetContent>
  );
}

export default function WebsiteKey() {
  return (
    <RequireRoute path="/integrations">
      <KeySheet />
    </RequireRoute>
  );
}
