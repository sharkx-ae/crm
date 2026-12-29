import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { t } from '../../lib/i18n/index.ts';
import { needsSignIn, problemDetail, type SetupPlatform } from '../../lib/integrations/setup.ts';
import { space } from '../../theme/theme.ts';
import { Notice } from '../states/notice.tsx';
import { Button } from '../ui/button.tsx';
import { Text } from '../ui/text.tsx';

type Of = { platform: SetupPlatform; projectId: string };

/** The way back to step 1, as in the web's wizard. That step itself says when it has to be done on the web (M20 S4). */
export function SignInAgain({ platform, projectId }: Of) {
  const router = useRouter();
  return (
    <Button
      label={t('integrations.source.signInAgain')}
      onPress={() =>
        router.replace({ pathname: '/setup-sign-in', params: { platform, projectId } })
      }
    />
  );
}

/** What went wrong: the step's own title, the platform's reason when it gave one, and a way forward. */
export function SetupProblem({
  platform,
  projectId,
  title,
  error,
  onRetry,
}: Of & {
  title: string;
  error: unknown;
  onRetry: () => void;
}) {
  const signIn = needsSignIn(error);
  return (
    <View style={styles.box}>
      <Notice icon="alert" text={`${title} ${problemDetail(error)}`} />
      {signIn ? (
        <>
          <Text tone="muted">{t('integrations.setup.signInAgain')}</Text>
          <SignInAgain platform={platform} projectId={projectId} />
        </>
      ) : null}
      <Button label={t('integrations.source.retry')} onPress={onRetry} />
    </View>
  );
}

const styles = StyleSheet.create({ box: { gap: space[3] } });
