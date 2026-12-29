import { StyleSheet, View } from 'react-native';
import { isStale } from '../../lib/api/error.ts';
import { errorMessage } from '../../lib/api/error-message.ts';
import { t } from '../../lib/i18n/index.ts';
import { space } from '../../theme/theme.ts';
import { useTheme } from '../../theme/theme-context.tsx';
import { Button } from '../ui/button.tsx';
import { Icon } from '../ui/icon.tsx';
import { Text } from '../ui/text.tsx';

// What happened and what to do, with a retry. Reads an ApiError (or anything) and never shows a code or a body.
export function ErrorState({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const { colors } = useTheme();
  if (isStale(error)) return null; // an answer of a session that is gone: nothing to show
  return (
    <View accessibilityLiveRegion="polite" style={styles.wrap}>
      <Icon name="alert" size={32} color={colors.danger} />
      <Text variant="section" style={styles.center}>
        {t('states.error.title')}
      </Text>
      <Text tone="muted" style={styles.center}>
        {errorMessage(error)}
      </Text>
      <Button label={t('common.retry')} onPress={onRetry} />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    alignItems: 'center',
    gap: space[3],
    paddingVertical: space[10],
    paddingHorizontal: space[4],
  },
  center: { textAlign: 'center' },
});
