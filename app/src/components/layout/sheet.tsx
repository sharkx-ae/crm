import type { ReactNode } from 'react';
import type { NativeStackNavigationOptions } from 'expo-router';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { keyboardPadding } from '../../lib/a11y/keyboard-padding.ts';
import { useKeyboardHeight } from '../../lib/a11y/use-keyboard-height.ts';
import { colors, radius, space } from '../../theme/theme.ts';
import { Text } from '../ui/text.tsx';

// Bottom sheets are native form sheets of the router (M1 spec D4): system drag to dismiss, detents, a grabber.
// A route opts in with `options={sheetOptions}` on its <Stack.Screen>; the content goes in <SheetContent>.
// If a platform needs a fallback later it changes here only.
export const sheetOptions: NativeStackNavigationOptions = {
  presentation: 'formSheet',
  headerShown: false,
  sheetGrabberVisible: true,
  sheetAllowedDetents: [0.5, 0.9],
  sheetCornerRadius: radius.panel,
  contentStyle: { backgroundColor: colors.panel },
};

export function SheetContent({
  title,
  children,
  footer,
}: {
  title: string;
  children: ReactNode;
  /** The sheet's one primary action, pinned to the bottom. */
  footer?: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const keyboard = keyboardPadding(useKeyboardHeight(), insets.bottom);
  return (
    <View style={[styles.page, { paddingBottom: keyboard }]}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text variant="section">{title}</Text>
        {children}
      </ScrollView>
      {footer ? (
        <View style={[styles.footer, { paddingBottom: space[4] + insets.bottom }]}>{footer}</View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.panel },
  content: { padding: space[5], gap: space[4] },
  footer: { paddingHorizontal: space[5], paddingTop: space[3], gap: space[2] },
});
