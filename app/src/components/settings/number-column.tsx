import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, useWindowDimensions } from 'react-native';
import { twoDigits } from '../../lib/settings/hours.ts';
import { WHEEL_ROWS, wheelOffset, wheelRow } from '../../lib/settings/wheel.ts';
import { radius, space } from '../../theme/theme.ts';
import { themed } from '../../theme/theme-context.tsx';
import { Text } from '../ui/text.tsx';

/** One wheel of a time or day sheet: tap a number. It opens with the chosen one in the middle. */
export function NumberColumn({
  label,
  count,
  value,
  onChange,
  first = 0,
  format = twoDigits,
}: {
  label: string;
  count: number;
  value: number;
  onChange: (value: number) => void;
  /** The number at the top: 1 for days and months, a year for years (M24 S8). */
  first?: number;
  /** How a number is written: a month by its name. */
  format?: (n: number) => string;
}) {
  const styles = useStyles();
  const row = wheelRow(useWindowDimensions().fontScale);
  // Only where it opens: a tap must not move the wheel under the finger.
  const [start] = useState(() => ({ x: 0, y: wheelOffset(value - first, count, row) }));
  return (
    <ScrollView
      nestedScrollEnabled
      accessibilityRole="radiogroup"
      accessibilityLabel={label}
      style={[styles.column, { height: row * WHEEL_ROWS }]}
      contentOffset={start}
    >
      {Array.from({ length: count }, (_, i) => {
        const n = first + i;
        return (
          <Pressable
            key={n}
            accessibilityRole="radio"
            accessibilityLabel={`${label} ${format(n)}`}
            accessibilityState={{ selected: n === value }}
            onPress={() => onChange(n)}
            style={[styles.item, { height: row }, n === value && styles.on]}
          >
            <Text variant={n === value ? 'section' : 'body'} tone={n === value ? 'ink' : 'muted'}>
              {format(n)}
            </Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    column: { minWidth: 96, flexGrow: 0 },
    item: {
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: radius.control,
      paddingHorizontal: space[4],
    },
    on: { backgroundColor: colors.accentSoft },
  }),
);
