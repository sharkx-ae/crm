import { Pressable, StyleSheet } from 'react-native';
import { colors, space } from '../../theme/theme.ts';
import { Icon, type IconName } from '../ui/icon.tsx';
import { Text } from '../ui/text.tsx';

// A row of the actions sheet, looking like ListRow's. Its own because a change must be off while offline or saving.
export function ActionRow({
  icon,
  title,
  onPress,
  first,
  danger = false,
  disabled = false,
}: {
  icon: IconName;
  title: string;
  onPress: () => void;
  first: boolean;
  danger?: boolean;
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        !first && styles.line,
        pressed && styles.pressed,
        disabled && styles.off,
      ]}
    >
      <Icon name={icon} size={22} color={danger ? colors.danger : colors.ink} />
      <Text style={styles.title}>{title}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    paddingHorizontal: space[4],
    paddingVertical: space[2],
  },
  line: { borderTopWidth: 1, borderTopColor: colors.line },
  pressed: { backgroundColor: colors.raised },
  off: { opacity: 0.5 },
  title: { flex: 1 },
});
