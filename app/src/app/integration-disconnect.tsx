import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { NotFoundScreen } from '../components/layout/not-found.tsx';
import { SheetContent } from '../components/layout/sheet.tsx';
import { Notice } from '../components/states/notice.tsx';
import { Button } from '../components/ui/button.tsx';
import { Text } from '../components/ui/text.tsx';
import { useToast } from '../components/ui/toast.tsx';
import { inboxStore } from '../lib/data/inbox-store.ts';
import { integrationsStore } from '../lib/data/integrations-store.ts';
import { t } from '../lib/i18n/index.ts';
import { platformOf } from '../lib/integrations/cards.ts';
import { disconnectProjectName } from '../lib/integrations/open-connection.ts';
import { useWaNumber } from '../lib/integrations/use-wa-number.ts';
import { alertGone } from '../lib/nav/alert-gone.ts';
import { onceAtATime } from '../lib/nav/once.ts';
import { RequireRoute } from '../lib/nav/require-route.tsx';
import { saveThen } from '../lib/nav/save-then.ts';
import { useClose } from '../lib/nav/use-close.ts';
import { useStillOpen } from '../lib/nav/use-still-open.ts';
import { useOffline } from '../lib/net/use-offline.ts';
import { useProject } from '../lib/session/project-context.tsx';
import { useSession } from '../lib/session/session-context.tsx';
import { space } from '../theme/theme.ts';

type ByPlatform = 'google' | 'tiktok' | 'linkedin' | 'whatsapp';
const BY_PLATFORM: readonly string[] = ['google', 'tiktok', 'linkedin', 'whatsapp'];

// Disconnect (M16 S1): the web's confirmation in three parts (what is removed, what stays, what happens after) and a
// plain "Disconnect" that does not close until the api answered. A failure keeps the sheet open with its message.
function DisconnectSheet() {
  const params = useLocalSearchParams<{
    projectId: string;
    platform: string;
    numberId?: string;
  }>();
  const platform = platformOf(String(params.platform ?? ''));
  const router = useRouter();
  const close = useClose();
  const stillOpen = useStillOpen();
  const { api } = useSession();
  const toast = useToast();
  const offline = useOffline();
  const project = useProject();
  // The confirmation names the client project it is for, read from the list by id (never passed as text).
  const projectName =
    project.status === 'ready' ? disconnectProjectName(project.options, params.projectId) : null;
  // A number's label and digits are read by its id, never passed through the address (M23-13).
  const number = useWaNumber(params.projectId, params.numberId || undefined);
  const [once] = useState(onceAtATime); // a second tap before the screen is drawn again
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!platform) return <NotFoundScreen />;

  const name = t(`integrations.platform.${platform}`);
  const group = (BY_PLATFORM.includes(platform) ? platform : null) as ByPlatform | null;
  const words = group
    ? {
        removes: t(`integrations.disconnect.byPlatform.${group}.removes`),
        stays: t(`integrations.disconnect.byPlatform.${group}.stays`),
        after: t(`integrations.disconnect.byPlatform.${group}.after`),
      }
    : {
        removes: t('integrations.disconnect.removes'),
        stays: t('integrations.disconnect.stays'),
        after: t('integrations.disconnect.after'),
      };
  const title = number.line
    ? t('integrations.disconnect.numberTitle', number.line)
    : t('integrations.disconnect.title', { platform: name });

  const confirm = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    await saveThen({
      save: async () => {
        await api.disconnectIntegration(params.projectId, platform, params.numberId || undefined);
        integrationsStore.bump(); // the cards and the list ask again
        if (platform === 'whatsapp') inboxStore.bump(); // and the Inbox, which says which numbers work
        toast(t('integrations.disconnect.done', { platform: name }));
      },
      stillOpen,
      leave: () => router.back(),
      failed: t('integrations.disconnect.failed'),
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
      title={title}
      footer={
        <>
          <Button label={t('integrations.disconnect.cancel')} disabled={busy} onPress={close} />
          <Button
            variant="danger"
            label={
              busy ? t('integrations.disconnect.working') : t('integrations.disconnect.confirm')
            }
            disabled={offline || busy || !projectName || !number.ready}
            onPress={() => void once(confirm)}
          />
        </>
      }
    >
      {projectName ? (
        <Text variant="bodyStrong">
          {t('integrations.disconnect.forProject', { name: projectName })}
        </Text>
      ) : null}
      <View style={styles.part}>
        <Text variant="bodyStrong">{t('integrations.disconnect.removesTitle')}</Text>
        <Text tone="muted">{words.removes}</Text>
      </View>
      <View style={styles.part}>
        <Text variant="bodyStrong">{t('integrations.disconnect.staysTitle')}</Text>
        <Text tone="muted">{words.stays}</Text>
      </View>
      <Text tone="muted">{words.after}</Text>
      {number.problem ? <Notice icon="alert" text={t('integrations.whatsapp.numberGone')} /> : null}
      {offline ? <Notice icon="offline" text={t('integrations.offlineReason')} /> : null}
      {error ? <Notice icon="alert" text={error} /> : null}
    </SheetContent>
  );
}

export default function IntegrationDisconnect() {
  return (
    <RequireRoute path="/integrations">
      <DisconnectSheet />
    </RequireRoute>
  );
}

const styles = StyleSheet.create({ part: { gap: space[1] } });
