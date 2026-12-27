import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { colors, MIN_TARGET, space } from '../../theme/theme.ts';
import { Text } from '../ui/text.tsx';

/** The brand's quiet bar: Mist at low opacity; the top row (or a status) takes a stronger colour. */
export const QUIET_BAR = `${colors.yan.mist}52`;

export type BarRow = {
  key: string;
  label: string;
  /** The number the bar is drawn from. */
  value: number;
  /** What is printed at the end of the row. */
  valueText: string;
  fill: string;
  leading?: ReactNode;
  /** A row that opens something is a button; otherwise it is plain text. */
  onPress?: () => void;
  hint?: string;
};

/**
 * Ranked horizontal bars (the web's RankedBars, the funnel and the response buckets): the label and the number are
 * always printed, the bar only shows the proportion, so no meaning rides on colour. A row that opens Leads is at least
 * 48 high.
 */
export function BarRows({ rows }: { rows: readonly BarRow[] }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <View style={styles.list}>
      {rows.map((r) => {
        const body = (
          <>
            <View style={styles.top}>
              <View style={styles.label}>
                {r.leading}
                <Text numberOfLines={2} style={styles.labelText}>
                  {r.label}
                </Text>
              </View>
              <Text variant="bodyStrong" style={styles.value}>
                {r.valueText}
              </Text>
            </View>
            <View style={styles.track}>
              <View
                style={[
                  styles.fill,
                  {
                    width: `${r.value === 0 ? 0 : Math.max(2, (r.value / max) * 100)}%`,
                    backgroundColor: r.fill,
                  },
                ]}
              />
            </View>
          </>
        );
        return r.onPress ? (
          <Pressable
            key={r.key}
            accessibilityRole="button"
            accessibilityLabel={`${r.label}: ${r.valueText}`}
            accessibilityHint={r.hint}
            onPress={r.onPress}
            style={[styles.row, styles.press]}
          >
            {body}
          </Pressable>
        ) : (
          <View
            key={r.key}
            accessible
            accessibilityLabel={`${r.label}: ${r.valueText}`}
            style={styles.row}
          >
            {body}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: space[3] },
  row: { gap: space[2] },
  press: { minHeight: MIN_TARGET, justifyContent: 'center' },
  top: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space[3],
  },
  label: { flexDirection: 'row', alignItems: 'center', gap: space[2], flexShrink: 1 },
  labelText: { flexShrink: 1 },
  value: { flexShrink: 0 },
  track: { height: 8, borderRadius: 4, backgroundColor: colors.hover, overflow: 'hidden' },
  fill: { height: 8, borderRadius: 4 },
});
