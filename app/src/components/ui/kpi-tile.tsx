import { StyleSheet, View } from 'react-native';
import type { TileLine } from '../../lib/format/overview-tiles.ts';
import { useLargeText } from '../../lib/layout/use-large-text.ts';
import { type Colors, layout } from '../../theme/theme.ts';
import { useTheme } from '../../theme/theme-context.tsx';
import { Card } from './card.tsx';
import { Icon, type IconName } from './icon.tsx';
import { Text } from './text.tsx';

const lines = (colors: Colors): Record<TileLine, string> => ({
  blue: colors.yan.blue,
  violet: colors.yan.violet,
  rose: colors.accent,
});

// One of at most six overview numbers, two per row on a phone and three from 600 pt (M9), one with large text: a small
// icon and a small label over a light Sora numeral, with a 3 pt top line in blue, violet or rose (M10 S5). The numeral is
// in the accent colour when it asks for attention (leads waiting for review).
export function KpiTile({
  label,
  value,
  columns = 2,
  icon,
  line = 'blue',
  accent = false,
  caption,
  captionSpoken,
}: {
  label: string;
  value: string;
  columns?: 2 | 3;
  icon?: IconName;
  line?: TileLine;
  accent?: boolean;
  /** A line under the numeral, such as the change from the period before (Reports, M18 S1). */
  caption?: string;
  /** What a screen reader says for the caption, when it needs more than the printed words (the direction). */
  captionSpoken?: string;
}) {
  const { colors } = useTheme();
  const large = useLargeText();
  return (
    <View
      style={[styles.tile, large ? styles.whole : columns === 3 ? styles.third : styles.half]}
      accessible
      accessibilityLabel={
        caption ? `${label}: ${value}. ${captionSpoken ?? caption}` : `${label}: ${value}`
      }
    >
      <Card tile>
        <View style={[styles.line, { backgroundColor: lines(colors)[line] }]} />
        <View style={styles.head}>
          {icon ? <Icon name={icon} size={16} color={colors.inkMuted} /> : null}
          <Text variant="label" style={styles.label}>
            {label}
          </Text>
        </View>
        <Text
          variant="numeral"
          tone={accent ? 'accent' : 'ink'}
          numberOfLines={1}
          adjustsFontSizeToFit
        >
          {value}
        </Text>
        {caption ? <Text variant="label">{caption}</Text> : null}
      </Card>
    </View>
  );
}

// The basis leaves room for the gap between tiles; grow fills the row.
const styles = StyleSheet.create({
  tile: { flexGrow: 1 },
  half: { flexBasis: '48%' },
  third: { flexBasis: '31%' },
  whole: { flexBasis: '100%' },
  line: { height: 3, borderRadius: 2, marginBottom: layout.line },
  head: { flexDirection: 'row', alignItems: 'center', gap: layout.icon },
  label: { flexShrink: 1 },
});
