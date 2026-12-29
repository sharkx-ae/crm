import type { ReactNode } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { type Edge, SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { keyboardPadding } from '../../lib/a11y/keyboard-padding.ts';
import { useKeyboardHeight } from '../../lib/a11y/use-keyboard-height.ts';
import { layout, space } from '../../theme/theme.ts';
import { themed, useTheme } from '../../theme/theme-context.tsx';
import { contentColumn, formColumn } from './column.ts';

// The container of every screen: safe areas (notch, island, home indicator, Android edge-to-edge), the page colour,
// keyboard avoidance for forms, pull to refresh, and a slot pinned to the bottom for the screen's one primary action
// (thumb zone, above the keyboard). M9: content sits in a centred column (640 pt, or 420 for a form) so a tablet never
// shows a stretched phone layout, and the left and right edges are always safe (landscape notch, fold, cutout).
export function Screen({
  children,
  header,
  footer,
  edges = ['top'],
  scroll = true,
  onRefresh,
  refreshing = false,
  padded = true,
  width = 'content',
}: {
  children: ReactNode;
  /** The top-fixed header (title, project chip, filters): it stays put while the body scrolls. */
  header?: ReactNode;
  /** The bottom-fixed action bar: full width, above the keyboard. */
  footer?: ReactNode;
  edges?: Edge[];
  scroll?: boolean;
  onRefresh?: () => void;
  refreshing?: boolean;
  padded?: boolean;
  /** 'form' is the narrow column of sign-in and the emailed code. */
  width?: 'content' | 'form';
}) {
  const { colors } = useTheme();
  const styles = useStyles();
  const column = width === 'form' ? formColumn : contentColumn;
  // The keyboard lifts the footer (and shrinks the scrolling body) on both platforms, edge-to-edge or not.
  const insets = useSafeAreaInsets();
  const pad = keyboardPadding(useKeyboardHeight(), edges.includes('bottom') ? insets.bottom : 0);
  const body = scroll ? (
    <ScrollView
      contentContainerStyle={[styles.content, column, padded && styles.padded]}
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
    <View style={[styles.content, column, padded && styles.padded]}>{children}</View>
  );
  return (
    <SafeAreaView edges={withSides(edges)} style={styles.page}>
      <View style={[styles.flex, { paddingBottom: pad }]}>
        {header ? (
          <View style={[styles.headerPad, column, padded && styles.padded0]}>{header}</View>
        ) : null}
        <View style={styles.flex}>{body}</View>
        {footer ? (
          <View style={styles.footerBar}>
            <View style={[styles.footer, column]}>{footer}</View>
          </View>
        ) : null}
      </View>
    </SafeAreaView>
  );
}

/** The sides are always safe: a phone in landscape, a foldable, a display cutout. */
export const withSides = (edges: Edge[]): Edge[] => [...new Set<Edge>([...edges, 'left', 'right'])];

const useStyles = themed((colors) =>
  StyleSheet.create({
    page: { flex: 1, backgroundColor: colors.page },
    flex: { flex: 1 },
    content: { flexGrow: 1, gap: layout.list },
    padded: { paddingHorizontal: layout.screen, paddingBottom: space[6] },
    headerPad: { gap: space[3], paddingBottom: space[3] },
    padded0: { paddingHorizontal: space[4] },
    footerBar: { alignItems: 'center' },
    footer: { paddingHorizontal: space[4], paddingVertical: space[3], gap: space[2] },
  }),
);
