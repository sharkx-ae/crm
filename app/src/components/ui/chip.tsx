import { Pressable, StyleSheet } from 'react-native';
import { colors, radius, space } from '../../theme/theme.ts';
import { Text } from './text.tsx';

// A filter chip. 36 high plus a 6 pt hit slop on each side = a 48 pt touch target.
export function Chip({
  label,
  selected = false,
  onPress,
}: {
  label: string;
  selected?: boolean;
  onPress: () => void;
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
      <Text variant="body" numberOfLines={1}>
        {label}
      </Text>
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
    justifyContent: 'center',
  },
  selected: { backgroundColor: colors.accentSoft, borderColor: colors.accent },
});
