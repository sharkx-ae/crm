import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { radius, space } from '../../theme/theme.ts';
import { themed, useTheme } from '../../theme/theme-context.tsx';
import { Icon } from './icon.tsx';
import { Text } from './text.tsx';

// One large choice in a sheet (mark, assign, project). At least 64 high: a thumb target, not a radio button.
export function OptionRow({
  title,
  hint,
  selected,
  onPress,
  leading,
  disabled = false,
}: {
  title: string;
  hint?: string;
  selected: boolean;
  onPress: () => void;
  leading?: ReactNode;
  disabled?: boolean;
}) {
  const { colors } = useTheme();
  const styles = useStyles();
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityLabel={hint ? `${title}. ${hint}` : title}
      accessibilityState={{ selected, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.row, selected && styles.on, disabled && styles.off]}
    >
      {leading}
      <View style={styles.text}>
        <Text variant="bodyStrong" numberOfLines={2}>
          {title}
        </Text>
        {hint ? (
          <Text tone="muted" numberOfLines={2}>
            {hint}
          </Text>
        ) : null}
      </View>
      {selected ? <Icon name="check" size={22} color={colors.accent} /> : null}
    </Pressable>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    row: {
      minHeight: 64,
      flexDirection: 'row',
      alignItems: 'center',
      gap: space[3],
      borderRadius: radius.control,
      borderWidth: 1,
      borderColor: colors.lineStrong,
      paddingHorizontal: space[4],
      paddingVertical: space[3],
    },
    on: { backgroundColor: colors.accentSoft, borderColor: colors.accent },
    off: { opacity: 0.5 },
    text: { flex: 1, gap: 0 },
  }),
);
