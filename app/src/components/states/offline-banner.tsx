import { StyleSheet, View } from 'react-native';
import { useOffline } from '../../lib/net/use-offline.ts';
import { t } from '../../lib/i18n/index.ts';
import { colors, space } from '../../theme/theme.ts';
import { Icon } from '../ui/icon.tsx';
import { Text } from '../ui/text.tsx';

/** The banner itself, for screens that decide on their own when to show it (and for the preview screen). */
export function OfflineNotice() {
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

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    paddingHorizontal: space[4],
    paddingVertical: space[3],
    backgroundColor: colors.raised,
  },
  text: { flex: 1 },
});
