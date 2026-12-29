import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { useLargeText } from '../../lib/layout/use-large-text.ts';
import { layout } from '../../theme/theme.ts';
import { Text, type TextProps } from './text.tsx';

/**
 * The first line of a card (M24 S2): the name at the start, the status pill or the time at the end of the same line. The
 * name wraps or shortens, never what stands at the end. With large text the end goes under the name, so neither is cut.
 */
export function CardHead({
  title,
  end,
  lines = 1,
  variant = 'bodyStrong',
}: {
  title: string;
  end?: ReactNode;
  /** How many lines the name may take at normal text size (0: all it needs); with large text it takes what it needs. */
  lines?: number;
  variant?: TextProps['variant'];
}) {
  const large = useLargeText();
  return (
    <View style={large ? styles.stack : styles.row}>
      <Text
        variant={variant}
        numberOfLines={large ? undefined : lines}
        style={large ? undefined : styles.name}
      >
        {title}
      </Text>
      {end ? <View style={styles.end}>{end}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: layout.picture,
  },
  stack: { alignItems: 'flex-start', gap: layout.line },
  name: { flex: 1 },
  end: { flexShrink: 0 },
});
