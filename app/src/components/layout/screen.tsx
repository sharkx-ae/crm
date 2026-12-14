import type { ReactNode } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { type Edge, SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { keyboardPadding } from '../../lib/a11y/keyboard-padding.ts';
import { useKeyboardHeight } from '../../lib/a11y/use-keyboard-height.ts';
import { colors, space } from '../../theme/theme.ts';

// The container of every screen: safe areas (notch, island, home indicator, Android edge-to-edge), the page colour,
// keyboard avoidance for forms, pull to refresh, and a slot pinned to the bottom for the screen's one primary action
// (thumb zone, above the keyboard).
export function Screen({
  children,
  footer,
  edges = ['top'],
  scroll = true,
  onRefresh,
  refreshing = false,
  padded = true,
}: {
  children: ReactNode;
  /** The bottom-fixed action bar: full width, above the keyboard. */
  footer?: ReactNode;
  edges?: Edge[];
  scroll?: boolean;
  onRefresh?: () => void;
  refreshing?: boolean;
  padded?: boolean;
}) {
  // The keyboard lifts the footer (and shrinks the scrolling body) on both platforms, edge-to-edge or not.
  const insets = useSafeAreaInsets();
  const pad = keyboardPadding(useKeyboardHeight(), edges.includes('bottom') ? insets.bottom : 0);
  const body = scroll ? (
    <ScrollView
      contentContainerStyle={[styles.content, padded && styles.padded]}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      refreshControl={
        onRefresh ? (
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={colors.accent}
            colors={[colors.accent]}
            progressBackgroundColor={colors.raised}
          />
        ) : undefined
      }
    >
      {children}
    </ScrollView>
  ) : (
    <View style={[styles.content, padded && styles.padded]}>{children}</View>
  );
  return (
    <SafeAreaView edges={edges} style={styles.page}>
      <View style={[styles.flex, { paddingBottom: pad }]}>
        <View style={styles.flex}>{body}</View>
        {footer ? <View style={styles.footer}>{footer}</View> : null}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.page },
  flex: { flex: 1 },
  content: { flexGrow: 1, gap: space[4] },
  padded: { paddingHorizontal: space[4], paddingBottom: space[6] },
  footer: { paddingHorizontal: space[4], paddingVertical: space[3], gap: space[2] },
});
