import { Pressable, StyleSheet } from 'react-native';
import { Icon, type IconName } from './icon.tsx';
import { colors, radius, space } from '../../theme/theme.ts';
import { Text } from './text.tsx';

// A filter chip. 36 high plus a 6 pt hit slop on each side = a 48 pt touch target.
export function Chip({
  label,
  selected = false,
  onPress,
  trailingIcon,
}: {
  label: string;
  selected?: boolean;
  onPress: () => void;
  trailingIcon?: IconName;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      hitSlop={6}
      onPress={onPress}
      style={[styles.chip, selected && styles.selected]}
    >
      <Text variant="body" numberOfLines={1} style={styles.label}>
        {label}
      </Text>
      {trailingIcon ? <Icon name={trailingIcon} size={18} /> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  chip: {
    height: 36,
    paddingHorizontal: space[3],
    borderRadius: radius.control,
    borderWidth: 1,
    borderColor: colors.lineStrong,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
  },
  label: { flexShrink: 1 },
  selected: { backgroundColor: colors.accentSoft, borderColor: colors.accent },
});
