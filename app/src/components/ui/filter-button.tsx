import { Pressable, StyleSheet, View } from 'react-native';
import { MIN_TARGET, radius } from '../../theme/theme.ts';
import { themed } from '../../theme/theme-context.tsx';
import { Icon } from './icon.tsx';
import { Text } from './text.tsx';

/** The square button beside a search field or in a header that opens a filter sheet; `count` = filters that are set. */
export function FilterButton({
  label,
  count,
  onPress,
}: {
  label: string;
  count: number;
  onPress: () => void;
}) {
  const styles = useStyles();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={count > 0 ? `${label}. ${count}` : label}
      accessibilityState={{ selected: count > 0 }}
      onPress={onPress}
      style={[styles.button, count > 0 && styles.on]}
    >
      <Icon name="filter" size={22} />
      {count > 0 ? (
        <View style={styles.badge}>
          <Text variant="label" allowFontScaling={false} style={styles.badgeText}>
            {count}
          </Text>
        </View>
      ) : null}
    </Pressable>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    button: {
      width: MIN_TARGET,
      height: MIN_TARGET,
      borderRadius: radius.control,
      borderWidth: 1,
      borderColor: colors.lineStrong,
      backgroundColor: colors.panel,
      alignItems: 'center',
      justifyContent: 'center',
    },
    on: { borderColor: colors.accent, backgroundColor: colors.accentSoft },
    badge: {
      position: 'absolute',
      top: -6,
      end: -6,
      minWidth: 20,
      height: 20,
      borderRadius: 10,
      backgroundColor: colors.accent,
      alignItems: 'center',
      justifyContent: 'center',
    },
    badgeText: { color: colors.onFill, lineHeight: 16, letterSpacing: 0 },
  }),
);
