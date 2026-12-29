import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { layout } from '../../theme/theme.ts';

// One row of a card grid (M9: lead cards go from one column to two from 600 pt). A virtualised list renders rows of
// this, so the column count can change with the window without remounting the list (numColumns cannot), and a
// short last row keeps its cell width instead of stretching.
export function GridRow<T>({
  items,
  columns,
  render,
}: {
  items: readonly T[];
  columns: number;
  render: (item: T) => ReactNode;
}) {
  const blanks = Math.max(0, columns - items.length);
  return (
    <View style={styles.row}>
      {items.map((item, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: the cell keeps its place in the row, the item inside has its own key
        <View key={i} style={styles.cell}>
          {render(item)}
        </View>
      ))}
      {Array.from({ length: blanks }, (_, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: empty filler cells have no identity
        <View key={`blank-${i}`} style={styles.cell} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: layout.list },
  cell: { flex: 1, minWidth: 0 },
});
