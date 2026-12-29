import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { layout } from '../../theme/theme.ts';
import { Text, type TextProps } from './text.tsx';

/** A titled part of a screen (M24 S2): 24 from what stands above it, 12 from its title to its content and between cards. */
export function Section({
  title,
  variant = 'label',
  children,
}: {
  title: string;
  variant?: TextProps['variant'];
  children: ReactNode;
}) {
  return (
    <View style={styles.section}>
      <Text variant={variant} accessibilityRole="header">
        {title}
      </Text>
      {children}
    </View>
  );
}

// The screen already leaves 12 between its children.
const styles = StyleSheet.create({
  section: { gap: layout.title, marginTop: layout.section - layout.list },
});
