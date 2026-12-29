import type { ReactNode } from 'react';
import { StyleSheet, View, type ViewStyle } from 'react-native';
import { radius, space } from '../../theme/theme.ts';
import { themed } from '../../theme/theme-context.tsx';

/** A panel: radius 20 (brand), the panel role, a hairline border. */
export function Card({ children, style }: { children: ReactNode; style?: ViewStyle }) {
  const styles = useStyles();
  return <View style={[styles.card, style]}>{children}</View>;
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    card: {
      backgroundColor: colors.panel,
      borderRadius: radius.panel,
      borderWidth: 1,
      borderColor: colors.line,
      padding: space[4],
    },
  }),
);
