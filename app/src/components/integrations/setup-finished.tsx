import { StyleSheet, View } from 'react-native';
import { t } from '../../lib/i18n/index.ts';
import type { SetupPlatform } from '../../lib/integrations/setup.ts';
import { space } from '../../theme/theme.ts';
import { themed, useTheme } from '../../theme/theme-context.tsx';
import { SourceMark } from '../leads/source-mark.tsx';
import { Icon } from '../ui/icon.tsx';
import { Text } from '../ui/text.tsx';

/** The end of a first setup (the mockup's "done", the web's `wizard.done`). */
export function SetupFinished({ platform }: { platform: SetupPlatform }) {
  const { colors } = useTheme();
  const styles = useStyles();
  return (
    <View style={styles.box}>
      <View>
        <SourceMark source={platform} size={88} />
        <View aria-hidden style={styles.badge}>
          <Icon name="check" size={22} color={colors.onAccent} />
        </View>
      </View>
      <Text variant="title" style={styles.centre} accessibilityLiveRegion="polite">
        {t('integrations.wizard.done.title', {
          platform: t(`integrations.platform.${platform}`),
        })}
      </Text>
      <Text tone="muted" style={styles.centre}>
        {t('integrations.wizard.done.body')}
      </Text>
    </View>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    box: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space[4] },
    badge: {
      position: 'absolute',
      end: -10,
      bottom: -10,
      width: 36,
      height: 36,
      borderRadius: 18,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.accent,
    },
    centre: { textAlign: 'center' },
  }),
);
