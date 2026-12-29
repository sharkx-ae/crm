import { Pressable, StyleSheet, View } from 'react-native';
import { useLargeText } from '../../lib/layout/use-large-text.ts';
import { cardShell, layout } from '../../theme/theme.ts';
import { themed, useTheme } from '../../theme/theme-context.tsx';
import { Icon } from './icon.tsx';
import { Text } from './text.tsx';

/** One number of a screen: Overview, Needs attention, Reports and the result of an import. */
export type Kpi = {
  key: string;
  /** The short title: one line at normal text size on a 360 wide phone (kpi-tile.test.ts measures it). */
  label: string;
  value: string;
  /** What a screen reader says, with the full name. By default "label: value". */
  spoken?: string;
  /** The number in the highlight colour: it asks for attention. */
  accent?: boolean;
  /** A line under the number, such as the change from the period before (Reports, M18 S1). */
  caption?: string;
  /** What a screen reader says for the caption, when it needs more than the printed words (the direction). */
  captionSpoken?: string;
  /** A card that opens something has an arrow at the end (Needs attention). */
  onPress?: () => void;
};

/**
 * Stat cards (M24 S3): two per row, three from 600 wide (M9), one with large text. A card left alone on the last row
 * takes the whole row, with the title at the start and the number at the end.
 */
export function KpiGrid({ tiles, columns = 2 }: { tiles: readonly Kpi[]; columns?: 2 | 3 }) {
  const large = useLargeText();
  const alone = !large && tiles.length % columns === 1 ? tiles.length - 1 : -1;
  return (
    <View style={styles.grid}>
      {tiles.map(({ key, ...tile }, i) => (
        <KpiTile
          key={key}
          {...tile}
          wide={i === alone}
          width={large || i === alone ? styles.whole : columns === 3 ? styles.third : styles.half}
        />
      ))}
    </View>
  );
}

// A short title over a light Sora numeral: no icon and no coloured line (M24 D1).
function KpiTile({
  label,
  value,
  spoken,
  accent = false,
  caption,
  captionSpoken,
  onPress,
  wide,
  width,
}: Omit<Kpi, 'key'> & { wide: boolean; width: object }) {
  const { colors } = useTheme();
  const card = useStyles();
  const said = spoken ?? `${label}: ${value}`;
  const name = caption ? `${said}. ${captionSpoken ?? caption}` : said;
  const title = (
    <Text variant="label" style={styles.label}>
      {label}
    </Text>
  );
  const number = (
    <Text
      variant="numeral"
      tone={accent ? 'accent' : 'ink'}
      numberOfLines={1}
      adjustsFontSizeToFit
    >
      {value}
    </Text>
  );
  const arrow = onPress ? <Icon name="forward" size={20} color={colors.inkMuted} /> : null;
  const inside = (
    <>
      {wide ? (
        <View style={styles.row}>
          {title}
          <View style={styles.end}>
            {number}
            {arrow}
          </View>
        </View>
      ) : (
        <>
          {title}
          {arrow ? (
            <View style={styles.row}>
              {number}
              {arrow}
            </View>
          ) : (
            number
          )}
        </>
      )}
      {caption ? <Text variant="label">{caption}</Text> : null}
    </>
  );
  return onPress ? (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={name}
      onPress={onPress}
      style={({ pressed }) => [card.card, width, pressed && card.pressed]}
    >
      {inside}
    </Pressable>
  ) : (
    <View accessible accessibilityLabel={name} style={[card.card, width]}>
      {inside}
    </View>
  );
}

// The basis leaves room for the gap between tiles; grow fills the row.
const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: layout.list },
  half: { flexBasis: '48%' },
  third: { flexBasis: '31%' },
  whole: { flexBasis: '100%' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: layout.icon,
  },
  end: { flexDirection: 'row', alignItems: 'center', gap: layout.icon },
  label: { flexShrink: 1 },
});

const useStyles = themed((colors) =>
  StyleSheet.create({
    card: { ...cardShell(colors), flexGrow: 1, padding: layout.tile, gap: layout.line },
    pressed: { backgroundColor: colors.hover },
  }),
);
