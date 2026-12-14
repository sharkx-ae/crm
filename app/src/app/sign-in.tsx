import { Redirect } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { YanLogo } from '../components/brand/yan-logo.tsx';
import { Screen } from '../components/layout/screen.tsx';
import { Button } from '../components/ui/button.tsx';
import { Text } from '../components/ui/text.tsx';
import { t } from '../lib/i18n/index.ts';
import { useSession } from '../lib/session/session-context.tsx';
import { space } from '../theme/theme.ts';

// M1: the sign-in screen is only a frame (lockup, "Powered by SHARKX"). The real sign-in is M2: password, emailed
// code with one-time-code autofill, trusted device. The preview buttons exist in development builds only.
export default function SignIn() {
  const { state, previewAs } = useSession();
  if (state.status === 'signedIn') return <Redirect href="/overview" />;
  return (
    <Screen
      scroll={false}
      edges={['top', 'bottom']}
      footer={
        __DEV__ ? (
          <>
            <Button
              variant="primary"
              label={t('shell.signIn.previewStaff')}
              onPress={() => previewAs('manager')}
            />
            <Button label={t('shell.signIn.previewClient')} onPress={() => previewAs('client')} />
          </>
        ) : null
      }
    >
      <View style={styles.center}>
        <YanLogo width={240} label={t('common.appName')} />
        <Text tone="muted" style={styles.text}>
          {t('shell.signIn.unavailable')}
        </Text>
      </View>
      <Text variant="label" tone="muted" style={styles.powered}>
        {t('common.poweredBy')}
      </Text>
    </Screen>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space[6] },
  text: { textAlign: 'center' },
  powered: { textAlign: 'center' },
});
