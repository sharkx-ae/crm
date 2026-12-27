import { useState } from 'react';
import { type LayoutChangeEvent, StyleSheet, View } from 'react-native';
import Svg, { Rect } from 'react-native-svg';
import { peakIndex } from '../../lib/reports/charts.ts';
import { colors, space } from '../../theme/theme.ts';
import { Text } from '../ui/text.tsx';

const HEIGHT = 84;
/** The brand's quiet bar: Mist at low opacity (chart-theme.json: ranked bars), the busiest in the accent. */
const QUIET = `${colors.yan.mist}52`;

/**
 * Leads by hour of the day or by weekday: one column per value, the busiest one in the accent colour and every column
 * named under the picture (or every few, for 24 hours). One image to a screen reader (`label`).
 */
export function ColumnChart({
  values,
  label,
  axis,
  every = 1,
}: {
  values: readonly number[];
  label: string;
  /** The text under column `i`. Called for every `every`-th column. */
  axis: (i: number) => string;
  every?: number;
}) {
  const [width, setWidth] = useState(0);
  const onLayout = (e: LayoutChangeEvent) => setWidth(Math.round(e.nativeEvent.layout.width));
  const max = Math.max(1, ...values);
  const peak = peakIndex(values);
  const gap = values.length > 12 ? 3 : 8;
  const bar =
    values.length > 0 ? Math.max(2, (width - gap * (values.length - 1)) / values.length) : 0;
  const cells = Math.ceil(values.length / every);
  return (
    <View style={styles.wrap}>
      <View
        onLayout={onLayout}
        accessible
        accessibilityRole="image"
        accessibilityLabel={label}
        style={{ height: HEIGHT }}
      >
        {width > 0 ? (
          <Svg width={width} height={HEIGHT}>
            {values.map((v, i) => {
              const h = v === 0 ? 2 : Math.max(4, (v / max) * (HEIGHT - 4));
              return (
                <Rect
                  // biome-ignore lint/suspicious/noArrayIndexKey: one column per hour or weekday, the order is the key
                  key={i}
                  x={i * (bar + gap)}
                  y={HEIGHT - h}
                  width={bar}
                  height={h}
                  rx={Math.min(3, bar / 2)}
                  fill={peak === i ? colors.accent : QUIET}
                />
              );
            })}
          </Svg>
        ) : null}
      </View>
      <View style={styles.axis} importantForAccessibility="no">
        {Array.from({ length: cells }, (_, c) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: fixed number of axis cells
          <View key={c} style={{ flex: Math.min(every, values.length - c * every) }}>
            <Text
              variant="label"
              tone="muted"
              numberOfLines={1}
              adjustsFontSizeToFit
              style={styles.axisText}
            >
              {axis(c * every)}
            </Text>
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: space[2] },
  axis: { flexDirection: 'row' },
  axisText: { textTransform: 'none', letterSpacing: 0 },
});
