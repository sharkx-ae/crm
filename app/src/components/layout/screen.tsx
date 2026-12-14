import type { ReactNode } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { type Edge, SafeAreaView } from 'react-native-safe-area-context';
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
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={styles.flex}>{body}</View>
        {footer ? <View style={styles.footer}>{footer}</View> : null}
      </KeyboardAvoidingView>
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
