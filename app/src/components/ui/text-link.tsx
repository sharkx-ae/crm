import { Pressable, StyleSheet } from 'react-native';
import { MIN_TARGET } from '../../theme/theme.ts';
import { Text } from './text.tsx';

/** A quiet text control, such as Clear in a sheet's title row. The touch target is a full 48. */
export function TextLink({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={12}
      style={styles.box}
    >
      <Text tone="link">{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // Drawn 24 high so it does not push the title row apart; the hit slop makes up the rest.
  box: { minWidth: MIN_TARGET, minHeight: 24, alignItems: 'flex-end', justifyContent: 'center' },
});
