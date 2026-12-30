import { useRouter } from 'expo-router';
import { useState } from 'react';
import { SheetContent } from '../components/layout/sheet.tsx';
import { Button } from '../components/ui/button.tsx';
import { Text } from '../components/ui/text.tsx';
import { t } from '../lib/i18n/index.ts';
import { once } from '../lib/nav/once.ts';
import { useClose } from '../lib/nav/use-close.ts';
import { RequireSession } from '../lib/session/require-session.tsx';
import { useSession } from '../lib/session/session-context.tsx';

function SignOutSheet() {
  const router = useRouter();
  const close = useClose();
  const { signOut } = useSession();
  const [first] = useState(once);

  // Close this sheet and the Account screen first, then end the session: a native sheet cannot be replaced from
  // underneath, so ending the session while it is open left it on screen on a phone.
  const confirm = () => {
    router.dismissAll();
    void signOut();
  };
  return (
    <SheetContent
      title={t('account.signOutTitle')}
      compact
      footer={
        <>
          <Button
            variant="danger"
            icon={null}
            label={t('account.signOut')}
            onPress={() => first(confirm)}
          />
          <Button label={t('account.stay')} onPress={close} />
        </>
      }
    >
      <Text tone="muted">{t('account.signOutBody')}</Text>
    </SheetContent>
  );
}

export default function SignOut() {
  return (
    <RequireSession>
      <SignOutSheet />
    </RequireSession>
  );
}
