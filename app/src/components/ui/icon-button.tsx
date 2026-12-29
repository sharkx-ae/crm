import { Pressable, StyleSheet } from 'react-native';
import { MIN_TARGET, radius } from '../../theme/theme.ts';
import { themed } from '../../theme/theme-context.tsx';
import { Icon, type IconName } from './icon.tsx';

/** An icon on its own as a 48 pt button. The label says what it does and for which item. */
export function IconButton({
  icon,
  label,
  onPress,
  disabled = false,
  framed = false,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
  disabled?: boolean;
  /** With an edge, for the menu of a card: three thin dots alone are easy to miss (M24 S2). */
  framed?: boolean;
}) {
  const styles = useStyles();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.box,
        framed && styles.framed,
        { opacity: disabled ? 0.4 : pressed ? 0.7 : 1 },
      ]}
    >
      <Icon name={icon} size={22} />
    </Pressable>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    box: {
      width: MIN_TARGET,
      height: MIN_TARGET,
      borderRadius: radius.control,
      alignItems: 'center',
      justifyContent: 'center',
    },
    framed: { borderWidth: 1, borderColor: colors.lineStrong },
  }),
);
