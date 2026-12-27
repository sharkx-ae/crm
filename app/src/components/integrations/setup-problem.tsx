import { StyleSheet, View } from 'react-native';
import { ApiError } from '../../lib/api/error.ts';
import { t } from '../../lib/i18n/index.ts';
import { reasonText } from '../../lib/integrations/cards.ts';
import { space } from '../../theme/theme.ts';
import { Notice } from '../states/notice.tsx';
import { Button } from '../ui/button.tsx';
import { Text } from '../ui/text.tsx';

/** Reasons whose answer is a fresh sign-in, not a retry (the web's list). */
const SIGN_IN_REASONS = new Set(['signin_expired', 'page_access_lost']);

/** The platform's reason in plain words (`details.reason`), when the catalog has words for it. */
export function reasonOf(error: unknown): string | null {
  if (!(error instanceof ApiError)) return null;
  const reason = error.details?.reason;
  return typeof reason === 'string' ? reasonText(reason) : null;
}
export const needsSignIn = (error: unknown): boolean =>
  error instanceof ApiError &&
  typeof error.details?.reason === 'string' &&
  SIGN_IN_REASONS.has(error.details.reason);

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
      <Notice
        icon="alert"
        text={`${title} ${reasonOf(error) ?? t('integrations.source.error.generic')}`}
      />
      {signIn ? <Text tone="muted">{t('integrations.setup.signInOnWeb')}</Text> : null}
      <Button label={t('integrations.source.retry')} onPress={onRetry} />
    </View>
  );
}

const styles = StyleSheet.create({ box: { gap: space[3] } });
