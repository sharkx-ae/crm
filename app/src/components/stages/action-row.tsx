import { Pressable, StyleSheet } from 'react-native';
import { radius, space } from '../../theme/theme.ts';
import { themed, useTheme } from '../../theme/theme-context.tsx';
import { Icon, type IconName } from '../ui/icon.tsx';
import { Text } from '../ui/text.tsx';

/** A row of a menu sheet that can be off: the first stage cannot move up. */
export function ActionRow({
  icon,
  title,
  onPress,
  disabled = false,
  danger = false,
}: {
  icon: IconName;
  title: string;
  onPress: () => void;
  disabled?: boolean;
  /** A danger icon; the words stay in ink (brand). */
  danger?: boolean;
}) {
  const { colors } = useTheme();
  const styles = useStyles();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && styles.pressed, disabled && styles.off]}
    >
      <Icon name={icon} size={22} color={danger ? colors.danger : colors.ink} />
      <Text style={styles.title}>{title}</Text>
    </Pressable>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    row: {
      minHeight: 56,
      flexDirection: 'row',
      alignItems: 'center',
      gap: space[3],
      paddingHorizontal: space[4],
      borderRadius: radius.control,
      borderWidth: 1,
      borderColor: colors.line,
    },
    pressed: { backgroundColor: colors.raised },
    off: { opacity: 0.4 },
    title: { flex: 1 },
  }),
);
