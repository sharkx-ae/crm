import { StyleSheet, View } from 'react-native';
import type { HealthState } from '../../contracts/common.ts';
import { t } from '../../lib/i18n/index.ts';
import { HEALTH_ICON } from '../../lib/integrations/cards.ts';
import { colors, radius, space } from '../../theme/theme.ts';
import { Icon } from '../ui/icon.tsx';
import { Text } from '../ui/text.tsx';

/** The icon colours of a health. The words stay in ink: a health is an icon and a word, never colour alone. */
const TONE: Record<HealthState, string> = {
  connected: colors.yan.blue,
  needs_attention: colors.yan.rose,
  broken: colors.danger,
  not_connected: colors.inkMuted,
};

export function HealthPill({ status }: { status: HealthState }) {
  return (
    <View accessible accessibilityLabel={t(`integrations.health.${status}`)} style={styles.pill}>
      <Icon name={HEALTH_ICON[status]} size={16} color={TONE[status]} />
      <Text numberOfLines={1} style={styles.text}>
        {t(`integrations.health.${status}`)}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: space[2],
    paddingHorizontal: space[3],
    paddingVertical: space[1],
    minHeight: 28,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.lineStrong,
  },
  text: { flexShrink: 1 },
});
