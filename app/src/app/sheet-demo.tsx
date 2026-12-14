import { useRouter } from 'expo-router';
import { SheetContent } from '../components/layout/sheet.tsx';
import { Button } from '../components/ui/button.tsx';
import { Text } from '../components/ui/text.tsx';
import { t } from '../lib/i18n/index.ts';
import { RequireSession } from '../lib/session/require-session.tsx';

// Development only: proves the native bottom sheet (detents, grabber, safe area, the one primary action pinned below).
function SheetDemoScreen() {
  const router = useRouter();
  return (
    <SheetContent
      title={t('account.sheetDemo')}
      footer={<Button variant="primary" label={t('common.close')} onPress={() => router.back()} />}
    >
      <Text tone="muted">{t('common.appName')}</Text>
    </SheetContent>
  );
}

export default function SheetDemo() {
  return (
    <RequireSession>
      <SheetDemoScreen />
    </RequireSession>
  );
}
