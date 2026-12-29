import type { ReactNode } from 'react';
import { StyleSheet, View, type ViewStyle } from 'react-native';
import { cardShell, layout } from '../../theme/theme.ts';
import { themed } from '../../theme/theme-context.tsx';

/** A panel. `tile` is a stat card or a small tile: 12 inside. Never a card inside a card. */
export function Card({
  children,
  style,
  tile = false,
}: {
  children: ReactNode;
  style?: ViewStyle;
  tile?: boolean;
}) {
  const styles = useStyles();
  return <View style={[styles.card, tile && styles.tile, style]}>{children}</View>;
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    card: cardShell(colors),
    tile: { padding: layout.tile, gap: layout.line },
  }),
);
