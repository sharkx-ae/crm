import { StyleSheet, View } from 'react-native';
import { themed } from '../../theme/theme-context.tsx';

/**
 * The line between two rows (M24 S2): it starts where the text starts, `start` points in from the row's start edge, and
 * runs to the end. It lies on the row's top edge, or on its bottom edge in a list that draws it under each row.
 */
export function Hairline({ start, bottom = false }: { start: number; bottom?: boolean }) {
  const styles = useStyles();
  return <View style={[styles.line, bottom ? styles.bottom : styles.top, { start }]} />;
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    line: { position: 'absolute', end: 0, height: 1, backgroundColor: colors.line },
    top: { top: 0 },
    bottom: { bottom: 0 },
  }),
);
