import { useMemo, useState } from 'react';
import { type LayoutChangeEvent, StyleSheet, View } from 'react-native';
import Svg, { Defs, Line, LinearGradient, Polyline, Stop } from 'react-native-svg';
import type { DayPoint } from '../../lib/reports/charts.ts';
import { space } from '../../theme/theme.ts';
import { useTheme } from '../../theme/theme-context.tsx';
import { gradients } from '../../theme/tokens.generated.ts';
import { Text } from '../ui/text.tsx';

const HEIGHT = 120;
const PAD = 6;

/**
 * Leads per day as one Spectrum line, with the period before as a dashed line (M18 S1, chart-theme.json: a single trend
 * is the Spectrum gradient; no fill under it). Two lines and a legend that says which is which by its line style and its
 * words, never by colour alone. The picture is one image to a screen reader: it reads `label`.
 */
export function TrendChart({
  points,
  label,
  currentLegend,
  previousLegend,
}: {
  points: readonly DayPoint[];
  /** The sentence a screen reader gets instead of the picture. */
  label: string;
  currentLegend: string;
  /** Absent when the period before had no leads: then no dashed line is drawn. */
  previousLegend: string | null;
}) {
  const { colors } = useTheme();
  const [width, setWidth] = useState(0);
  const onLayout = (e: LayoutChangeEvent) => setWidth(Math.round(e.nativeEvent.layout.width));

  // Up to 366 points: the strings are built once per answer and width, never per frame.
  const lines = useMemo(() => {
    if (width === 0 || points.length === 0) return null;
    const max = Math.max(1, ...points.map((p) => Math.max(p.count, p.previous ?? 0)));
    const x = (i: number) => (points.length > 1 ? (i * width) / (points.length - 1) : width / 2);
    const y = (v: number) => HEIGHT - PAD - (v / max) * (HEIGHT - PAD * 2);
    const current = points.map((p, i) => `${x(i).toFixed(1)},${y(p.count).toFixed(1)}`).join(' ');
    const previous = previousLegend
      ? points.map((p, i) => `${x(i).toFixed(1)},${y(p.previous ?? 0).toFixed(1)}`).join(' ')
      : null;
    return { current, previous };
  }, [points, width, previousLegend]);

  const [from, via, to] = gradients.spectrum.stops;
  const first = points[0]?.label ?? '';
  const last = points[points.length - 1]?.label ?? '';
  return (
    <View style={styles.wrap}>
      <View
        onLayout={onLayout}
        accessible
        accessibilityRole="image"
        accessibilityLabel={label}
        style={{ height: HEIGHT }}
      >
        {width > 0 && lines ? (
          <Svg width={width} height={HEIGHT}>
            <Defs>
              <LinearGradient
                id="trend"
                x1="0"
                y1="0"
                x2={width}
                y2="0"
                gradientUnits="userSpaceOnUse"
              >
                <Stop offset="0" stopColor={from} />
                <Stop offset="0.5" stopColor={via} />
                <Stop offset="1" stopColor={to} />
              </LinearGradient>
            </Defs>
            {[PAD, HEIGHT / 2, HEIGHT - PAD].map((yy) => (
              <Line
                key={yy}
                x1={0}
                x2={width}
                y1={yy}
                y2={yy}
                stroke={colors.chartGrid}
                strokeWidth={1}
              />
            ))}
            {lines.previous ? (
              <Polyline
                points={lines.previous}
                fill="none"
                stroke={colors.chartAxis}
                strokeWidth={1.5}
                strokeDasharray="4 4"
                strokeLinejoin="round"
              />
            ) : null}
            <Polyline
              points={lines.current}
              fill="none"
              stroke="url(#trend)"
              strokeWidth={3}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          </Svg>
        ) : null}
      </View>
      <View style={styles.axis} importantForAccessibility="no">
        <Text variant="label" tone="muted" style={styles.axisText}>
          {first}
        </Text>
        <Text variant="label" tone="muted" style={styles.axisText}>
          {last}
        </Text>
      </View>
      <View style={styles.legend}>
        <View style={styles.key}>
          <Svg width={28} height={8}>
            <Line x1={0} x2={28} y1={4} y2={4} stroke={via} strokeWidth={3} strokeLinecap="round" />
          </Svg>
          <Text tone="muted">{currentLegend}</Text>
        </View>
        {previousLegend ? (
          <View style={styles.key}>
            <Svg width={28} height={8}>
              <Line
                x1={0}
                x2={28}
                y1={4}
                y2={4}
                stroke={colors.chartAxis}
                strokeWidth={1.5}
                strokeDasharray="4 4"
              />
            </Svg>
            <Text tone="muted">{previousLegend}</Text>
          </View>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: space[2] },
  axis: { flexDirection: 'row', justifyContent: 'space-between' },
  axisText: { textTransform: 'none', letterSpacing: 0 },
  legend: { flexDirection: 'row', flexWrap: 'wrap', columnGap: space[4], rowGap: space[1] },
  key: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
});
