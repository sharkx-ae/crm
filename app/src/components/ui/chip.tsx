import type { ReactNode } from 'react';
import { Pressable, StyleSheet } from 'react-native';
import { useLargeText } from '../../lib/layout/use-large-text.ts';
import { layout, radius, space } from '../../theme/theme.ts';
import { themed } from '../../theme/theme-context.tsx';
import { Icon, type IconName } from './icon.tsx';
import { Text } from './text.tsx';

// A filter chip. 36 high plus a 6 pt hit slop on each side = a 48 pt touch target. The chosen one has an edge twice as
// thick as well as the highlight colours: in Light its tint is the page colour, so colour alone would not show it (M24).
// The padding gives up what the edge takes, so a chip has one size, chosen or not, and a wrapped row never re-flows.
export function Chip({
  label,
  selected = false,
  onPress,
  trailingIcon,
  leading,
}: {
  label: string;
  selected?: boolean;
  onPress: () => void;
  trailingIcon?: IconName;
  /** Something before the label, such as a source mark (decorative: the label carries the meaning). */
  leading?: ReactNode;
}) {
  const styles = useStyles();
  const large = useLargeText();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      hitSlop={6}
      onPress={onPress}
      style={[styles.chip, selected && styles.selected]}
    >
      {leading}
      <Text variant="body" numberOfLines={large ? undefined : 1} style={styles.label}>
        {label}
      </Text>
      {trailingIcon ? <Icon name={trailingIcon} size={18} /> : null}
    </Pressable>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    chip: {
      minHeight: 36,
      maxWidth: '100%', // a long client project name ends in an ellipsis instead of leaving the screen
      paddingHorizontal: space[3],
      paddingVertical: 1,
      borderRadius: radius.control,
      borderWidth: 1,
      borderColor: colors.lineStrong,
      flexDirection: 'row',
      alignItems: 'center',
      gap: layout.icon,
    },
    label: { flexShrink: 1 },
    selected: {
      backgroundColor: colors.accentSoft,
      borderColor: colors.accent,
      borderWidth: 2,
      paddingHorizontal: space[3] - 1,
      paddingVertical: 0,
    },
  }),
);
