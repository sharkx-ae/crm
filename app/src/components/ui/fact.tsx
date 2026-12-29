import { StyleSheet, View } from 'react-native';
import { layout } from '../../theme/theme.ts';
import { Text } from './text.tsx';

/**
 * A title and its one value on the same line (M24 S2): no value stands alone on a line when there is room beside its
 * title. One that does not fit goes under it, on the same start edge.
 */
export function Fact({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.fact}>
      <Text tone="muted">{label}</Text>
      <Text style={styles.value}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  fact: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    columnGap: layout.picture,
    rowGap: layout.line,
  },
  value: { flexShrink: 1 },
});
