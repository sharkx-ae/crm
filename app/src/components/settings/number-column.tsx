import { Pressable, ScrollView, StyleSheet } from 'react-native';
import { twoDigits } from '../../lib/settings/hours.ts';
import { colors, MIN_TARGET, radius, space } from '../../theme/theme.ts';
import { Text } from '../ui/text.tsx';

const ROW = MIN_TARGET;
const ROWS = 5;

/** One wheel of the time sheet: tap a number. It opens with the chosen one in the middle. */
export function NumberColumn({
  label,
  count,
  value,
  onChange,
}: {
  label: string;
  count: number;
  value: number;
  onChange: (value: number) => void;
}) {
  return (
    <ScrollView
      nestedScrollEnabled
      accessibilityRole="radiogroup"
      accessibilityLabel={label}
      style={styles.column}
      contentOffset={{ x: 0, y: Math.max(0, value - Math.floor(ROWS / 2)) * ROW }}
    >
      {Array.from({ length: count }, (_, n) => (
        <Pressable
          key={twoDigits(n)}
          accessibilityRole="radio"
          accessibilityLabel={`${label} ${twoDigits(n)}`}
          accessibilityState={{ selected: n === value }}
          onPress={() => onChange(n)}
          style={[styles.item, n === value && styles.on]}
        >
          <Text variant={n === value ? 'section' : 'body'} tone={n === value ? 'ink' : 'muted'}>
            {twoDigits(n)}
          </Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  column: { height: ROW * ROWS, minWidth: 96, flexGrow: 0 },
  item: {
    minHeight: ROW,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.control,
    paddingHorizontal: space[4],
  },
  on: { backgroundColor: colors.accentSoft },
});
