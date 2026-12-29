import { Linking, StyleSheet, View } from 'react-native';
import { getEnv } from '../../lib/env.ts';
import { t } from '../../lib/i18n/index.ts';
import { space } from '../../theme/theme.ts';
import { Button } from '../ui/button.tsx';
import { Text } from '../ui/text.tsx';

/** Signing in on the web, where the app cannot: switched off, or an older phone (M20 S4). */
export function ConnectOnWeb({
  projectId,
  kind,
}: {
  projectId: string;
  kind: 'connect' | 'reconnect';
}) {
  const { webUrl } = getEnv();
  return (
    <View style={styles.box}>
      <Text tone="muted">
        {t(
          kind === 'connect' ? 'integrations.hub.connectOnWeb' : 'integrations.hub.reconnectOnWeb',
        )}
      </Text>
      {webUrl ? (
        <Button
          label={t('integrations.signIn.onWeb')}
          onPress={() => void Linking.openURL(`${webUrl}/p/${projectId}/integrations`)}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({ box: { gap: space[3] } });
