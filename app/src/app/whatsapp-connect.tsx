import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Share } from 'react-native';
import { SheetContent } from '../components/layout/sheet.tsx';
import { Notice } from '../components/states/notice.tsx';
import { Button } from '../components/ui/button.tsx';
import { Text } from '../components/ui/text.tsx';
import { getEnv } from '../lib/env.ts';
import { t } from '../lib/i18n/index.ts';
import { computerLink } from '../lib/integrations/website.ts';
import { onceAtATime } from '../lib/nav/once.ts';
import { RequireRoute } from '../lib/nav/require-route.tsx';
import { useClose } from '../lib/nav/use-close.ts';
import { useStillOpen } from '../lib/nav/use-still-open.ts';

// Connect or reconnect a WhatsApp number (M16 S5). Meta's QR pop-up has to be scanned by the WhatsApp Business app, which
// is usually on this very phone, so the app does not offer it: it explains and sends the person a link for a computer.
// The link holds no sign-in.
function ComputerSheet() {
  const { projectId } = useLocalSearchParams<{ projectId: string }>();
  const router = useRouter();
  const close = useClose();
  const stillOpen = useStillOpen();
  const [once] = useState(onceAtATime);
  const webUrl = getEnv().webUrl;
  const send = async () => {
    if (!webUrl) return;
    const url = computerLink(webUrl, projectId);
    await Share.share({
      message: t('integrations.whatsapp.computer.shareMessage', { url }),
    })
      .then(() => {
        if (stillOpen()) router.back(); // a sheet closed while sharing must not close the screen under it (M23-07)
      })
      .catch(() => undefined);
  };
  return (
    <SheetContent
      title={t('integrations.whatsapp.computer.title')}
      footer={
        <>
          <Button
            variant="primary"
            icon="share"
            label={t('integrations.whatsapp.computer.send')}
            disabled={!webUrl}
            onPress={() => void once(send)}
          />
          <Button label={t('integrations.whatsapp.computer.close')} onPress={close} />
        </>
      }
    >
      <Text>{t('integrations.whatsapp.computer.body')}</Text>
      <Text tone="muted">{t('integrations.whatsapp.computer.after')}</Text>
      {webUrl ? null : <Notice icon="info" text={t('integrations.whatsapp.computer.noWebUrl')} />}
    </SheetContent>
  );
}

export default function WhatsAppConnect() {
  return (
    <RequireRoute path="/integrations">
      <ComputerSheet />
    </RequireRoute>
  );
}
