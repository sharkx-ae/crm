import { useState } from 'react';
import { type LayoutChangeEvent, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { colors } from '../../theme/theme.ts';

/**
 * One small line for one series (a card, not a dashboard: M0d). Violet on the panel, a dot on the last day, the
 * summary read by screen readers instead of the drawing.
 */
export function Sparkline({
  values,
  label,
  height = 72,
}: {
  values: number[];
  label: string;
  height?: number;
}) {
  const [width, setWidth] = useState(0);
  const onLayout = (e: LayoutChangeEvent) => setWidth(Math.round(e.nativeEvent.layout.width));
  const pad = 6;
  const max = Math.max(1, ...values);
  const points = values.map((v, i) => {
    const x = pad + (i * (width - 2 * pad)) / Math.max(1, values.length - 1);
    const y = height - pad - (v / max) * (height - 2 * pad);
    return [x, y] as const;
  });
  const d = points
    .map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`)
    .join(' ');
  const last = points[points.length - 1];
  return (
    <View
      onLayout={onLayout}
      accessible
      accessibilityRole="image"
      accessibilityLabel={label}
      style={{ height }}
    >
      {width > 0 && values.length > 1 ? (
        <Svg width={width} height={height}>
          <Path
            d={d}
            stroke={colors.yan.violet}
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
          />
          {last ? <Circle cx={last[0]} cy={last[1]} r={4} fill={colors.yan.violet} /> : null}
        </Svg>
      ) : null}
    </View>
  );
}
