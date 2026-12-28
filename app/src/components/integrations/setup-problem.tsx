import { StyleSheet, View } from 'react-native';
import { t } from '../../lib/i18n/index.ts';
import { needsSignIn, problemDetail } from '../../lib/integrations/setup.ts';
import { space } from '../../theme/theme.ts';
import { Notice } from '../states/notice.tsx';
import { Button } from '../ui/button.tsx';
import { Text } from '../ui/text.tsx';

/** What went wrong: the step's own title, the platform's reason when it gave one, and a way forward. */
export function SetupProblem({
  title,
  error,
  onRetry,
}: {
  title: string;
  error: unknown;
  onRetry: () => void;
}) {
  const signIn = needsSignIn(error);
  return (
    <View style={styles.box}>
      <Notice icon="alert" text={`${title} ${problemDetail(error)}`} />
      {signIn ? <Text tone="muted">{t('integrations.setup.signInOnWeb')}</Text> : null}
      <Button label={t('integrations.source.retry')} onPress={onRetry} />
    </View>
  );
}

const styles = StyleSheet.create({ box: { gap: space[3] } });
