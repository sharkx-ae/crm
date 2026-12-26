import Constants from 'expo-constants';
import { useRouter } from 'expo-router';
import { Linking, StyleSheet } from 'react-native';
import { Screen } from '../components/layout/screen.tsx';
import { Button } from '../components/ui/button.tsx';
import { Card } from '../components/ui/card.tsx';
import { Text } from '../components/ui/text.tsx';
import { getEnv } from '../lib/env.ts';
import { t } from '../lib/i18n/index.ts';
import { PUSH_ENABLED } from '../lib/push/flag.ts';
import { RequireSession } from '../lib/session/require-session.tsx';
import { useMe } from '../lib/session/session-context.tsx';
import { space } from '../theme/theme.ts';

// Account: who is signed in, the role, the privacy policy (the web page), sign out (after a confirm sheet), the
// version, and "Powered by SHARKX" as a plain text label.
function MoreScreen() {
  const router = useRouter();
  const me = useMe();
  const webUrl = getEnv().webUrl;
  return (
    <Screen
      edges={['bottom']}
      footer={
        <Button
          variant="danger"
          label={t('account.signOut')}
          onPress={() => router.push('/sign-out')}
        />
      }
    >
      <Card style={styles.card}>
        <Text variant="label" tone="muted">
          {t('account.signedInAs')}
        </Text>
        <Text numberOfLines={1}>{me.email}</Text>
        <Text variant="label" tone="muted" style={styles.gap}>
          {t('account.roleLabel')}
        </Text>
        <Text>{t(`account.role.${me.role}`)}</Text>
      </Card>
      <Button
        label={t(me.role === 'client' ? 'support.openButton' : 'support.openButtonStaff')}
        onPress={() => router.push('/support')}
      />
      {PUSH_ENABLED ? (
        <Button label={t('notifications.title')} onPress={() => router.push('/notifications')} />
      ) : null}
      {webUrl ? (
        <Button label={t('account.privacy')} onPress={() => Linking.openURL(`${webUrl}/privacy`)} />
      ) : null}
      {__DEV__ ? (
        <>
          <Button label={t('account.statesDemo')} onPress={() => router.push('/states-demo')} />
          <Button label={t('account.sheetDemo')} onPress={() => router.push('/sheet-demo')} />
        </>
      ) : null}
      <Text variant="label" tone="muted" style={styles.center}>
        {t('account.version', { version: Constants.expoConfig?.version ?? '0' })}
      </Text>
      <Text variant="label" tone="muted" style={styles.center}>
        {t('common.poweredBy')}
      </Text>
    </Screen>
  );
}

export default function More() {
  return (
    <RequireSession>
      <MoreScreen />
    </RequireSession>
  );
}

const styles = StyleSheet.create({
  card: { gap: space[1] },
  gap: { marginTop: space[3] },
  center: { textAlign: 'center' },
});
