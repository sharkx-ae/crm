import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Linking } from 'react-native';
import { SheetContent } from '../components/layout/sheet.tsx';
import { Button } from '../components/ui/button.tsx';
import { Text } from '../components/ui/text.tsx';
import { getEnv } from '../lib/env.ts';
import { t } from '../lib/i18n/index.ts';
import { once } from '../lib/nav/once.ts';

// Reset happens on the web page (M1 spec D6): the same code, the same limits, no extra public route on the phone.
export default function ForgotPassword() {
  const router = useRouter();
  const [first] = useState(once);
  const webUrl = getEnv().webUrl;
  return (
    <SheetContent
      title={t('auth.forgot.title')}
      footer={
        <>
          {webUrl ? (
            <Button
              variant="primary"
              label={t('auth.forgot.open')}
              onPress={() =>
                first(() => {
                  void Linking.openURL(`${webUrl}/reset`);
                  router.back();
                })
              }
            />
          ) : null}
          <Button label={t('auth.forgot.cancel')} onPress={() => router.back()} />
        </>
      }
    >
      <Text tone="muted">{webUrl ? t('auth.forgot.body') : t('auth.forgot.unavailable')}</Text>
    </SheetContent>
  );
}
