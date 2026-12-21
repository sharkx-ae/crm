import { StyleSheet, View } from 'react-native';
import { Card } from './card.tsx';
import { Text } from './text.tsx';

// One of at most six overview numbers, two per row on a phone and three from 600 pt (M9): a mono caps label over a
// light Sora numeral.
export function KpiTile({
  label,
  value,
  columns = 2,
}: {
  label: string;
  value: string;
  columns?: 2 | 3;
}) {
  return (
    <View
      style={[styles.tile, columns === 3 ? styles.third : styles.half]}
      accessible
      accessibilityLabel={`${label}: ${value}`}
    >
      <Card>
        <Text variant="label" tone="muted" numberOfLines={2}>
          {label}
        </Text>
        <Text variant="numeral" numberOfLines={1} adjustsFontSizeToFit>
          {value}
        </Text>
      </Card>
    </View>
  );
}

// The basis leaves room for the gap between tiles; grow fills the row.
const styles = StyleSheet.create({
  tile: { flexGrow: 1 },
  half: { flexBasis: '48%' },
  third: { flexBasis: '31%' },
});
