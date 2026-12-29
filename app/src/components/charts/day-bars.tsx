import { useState } from 'react';
import { type LayoutChangeEvent, View } from 'react-native';
import Svg, { Rect } from 'react-native-svg';
import { useTheme } from '../../theme/theme-context.tsx';

/**
 * Leads per day as one bar per day (M10 S5): muted accent bars, the best day in full accent. The chart is one picture to
 * a screen reader: it reads `label` (the sentence with the total, the average and the best day), never bar by bar.
 */
export function DayBars({
  values,
  label,
  height = 96,
}: {
  values: number[];
  label: string;
  height?: number;
}) {
  const { colors } = useTheme();
  const [width, setWidth] = useState(0);
  const onLayout = (e: LayoutChangeEvent) => setWidth(Math.round(e.nativeEvent.layout.width));
  const max = Math.max(1, ...values);
  const best = values.indexOf(Math.max(...values));
  const hasBest = Math.max(...values) > 0;
  const gap = 3;
  const bar =
    values.length > 0 ? Math.max(2, (width - gap * (values.length - 1)) / values.length) : 0;
  return (
    <View
      onLayout={onLayout}
      accessible
      accessibilityRole="image"
      accessibilityLabel={label}
      style={{ height }}
    >
      {width > 0 ? (
        <Svg width={width} height={height}>
          {values.map((v, i) => {
            const h = v === 0 ? 2 : Math.max(4, (v / max) * (height - 4));
            return (
              <Rect
                // biome-ignore lint/suspicious/noArrayIndexKey: one bar per day, the order is the key
                key={i}
                x={i * (bar + gap)}
                y={height - h}
                width={bar}
                height={h}
                rx={Math.min(3, bar / 2)}
                fill={hasBest && i === best ? colors.accent : colors.dayBar}
              />
            );
          })}
        </Svg>
      ) : null}
    </View>
  );
}
