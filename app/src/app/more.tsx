import Constants from 'expo-constants';
import { useRouter } from 'expo-router';
import { Linking, StyleSheet } from 'react-native';
import { Screen } from '../components/layout/screen.tsx';
import { Button } from '../components/ui/button.tsx';
import { Card } from '../components/ui/card.tsx';
import { Text } from '../components/ui/text.tsx';
import { getEnv } from '../lib/env.ts';
import { t } from '../lib/i18n/index.ts';
import { useSession } from '../lib/session/session-context.tsx';
import { space } from '../theme/theme.ts';
import { RequireSession } from '../lib/session/require-session.tsx';

// Account: role, privacy policy (the web page), sign out, version, "Powered by SHARKX" as plain text.
function MoreScreen() {
  const router = useRouter();
  const { state, signOut } = useSession();
  const role = state.status === 'signedIn' ? state.session.role : null;
  const webUrl = getEnv().webUrl;
  return (
    <Screen
      edges={['bottom']}
      footer={<Button variant="danger" label={t('account.signOut')} onPress={signOut} />}
    >
      {role ? (
        <Card style={styles.card}>
          <Text variant="label" tone="muted">
            {t('account.roleLabel')}
          </Text>
          <Text>{t(`account.role.${role}`)}</Text>
        </Card>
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

const styles = StyleSheet.create({
  card: { gap: space[1] },
  center: { textAlign: 'center' },
});

export default function More() {
  return (
    <RequireSession>
      <MoreScreen />
    </RequireSession>
  );
}
