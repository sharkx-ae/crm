import { StyleSheet, View } from 'react-native';
import { Card } from './card.tsx';
import { Text } from './text.tsx';

// One of at most six overview numbers, two per row: a mono caps label over a light Sora numeral.
export function KpiTile({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.tile} accessible accessibilityLabel={`${label}: ${value}`}>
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

const styles = StyleSheet.create({ tile: { flexBasis: '48%', flexGrow: 1 } });
