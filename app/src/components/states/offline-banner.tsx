import { StyleSheet, View } from 'react-native';
import { t } from '../../lib/i18n/index.ts';
import { useOffline } from '../../lib/net/use-offline.ts';
import { space } from '../../theme/theme.ts';
import { themed, useTheme } from '../../theme/theme-context.tsx';
import { Icon } from '../ui/icon.tsx';
import { Text } from '../ui/text.tsx';

/** The banner itself, for screens that decide on their own when to show it (and for the preview screen). */
export function OfflineNotice() {
  const { colors } = useTheme();
  const styles = useStyles();
  return (
    <View accessibilityRole="alert" accessible style={styles.bar}>
      <Icon name="offline" size={20} color={colors.ink} />
      <Text style={styles.text}>{t('states.offline.banner')}</Text>
    </View>
  );
}

/** Shown while the phone is offline: read what is on screen, actions are paused (each says why). */
export function OfflineBanner() {
  return useOffline() ? <OfflineNotice /> : null;
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    bar: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: space[3],
      paddingHorizontal: space[4],
      paddingVertical: space[3],
      backgroundColor: colors.raised,
      borderBottomWidth: 1,
      borderBottomColor: colors.pillEdge,
    },
    text: { flex: 1 },
  }),
);
