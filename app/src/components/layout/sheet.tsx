import type { NativeStackNavigationOptions } from 'expo-router';
import { type ReactNode, useRef } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { keyboardPadding } from '../../lib/a11y/keyboard-padding.ts';
import { useKeyboardHeight } from '../../lib/a11y/use-keyboard-height.ts';
import { t } from '../../lib/i18n/index.ts';
import { dialogMaxHeight } from '../../lib/layout/dialog.ts';
import { sheetSize } from '../../lib/layout/sheet-size.ts';
import { DIALOG_MAX_WIDTH, isWide, type SizeClass } from '../../lib/layout/size-class.ts';
import { useSizeClass } from '../../lib/layout/use-size-class.ts';
import { useClose } from '../../lib/nav/use-close.ts';
import { type Colors, radius, space } from '../../theme/theme.ts';
import { themed } from '../../theme/theme-context.tsx';
import { Text } from '../ui/text.tsx';

// Bottom sheets are native form sheets of the router (M1 spec D4): system drag to dismiss, a grabber.
// A route opts in with `options={sheetOptionsFor(sizeClass, colors)}` on its <Stack.Screen>; the content goes in <SheetContent>.
// M24 S5: every sheet is as tall as its content (`fitToContents`), at most 90 % of the window; past that its content
// scrolls between the title and the buttons. The library sizes such a sheet from its content, so a ScrollView with no
// limit would make it taller than the screen and put the buttons out of view (the reason it was fixed at 90 % before).
// The limit is therefore given to the content itself (sheet-size.ts), and nothing here may use `flex: 1` on a phone.
// M9: from 600 pt wide a sheet is a centred dialog (max 480 pt) over a dimmed screen instead of a bottom sheet that
// would stretch across a tablet. If a platform needs a fallback later it changes here only.
export const sheetOptions = (colors: Colors): NativeStackNavigationOptions => ({
  presentation: 'formSheet',
  headerShown: false,
  sheetGrabberVisible: true,
  sheetAllowedDetents: 'fitToContents',
  sheetCornerRadius: radius.panel,
  contentStyle: { backgroundColor: colors.panel },
});

/** The same route as a dialog: transparent, so <SheetContent> draws the scrim and the card. */
export const dialogOptions: NativeStackNavigationOptions = {
  presentation: 'transparentModal',
  animation: 'fade',
  headerShown: false,
  contentStyle: { backgroundColor: 'transparent' },
};

export const sheetOptionsFor = (
  sizeClass: SizeClass,
  colors: Colors,
): NativeStackNavigationOptions => (isWide(sizeClass) ? dialogOptions : sheetOptions(colors));

/** The same: every sheet is compact now. Kept so a route that names it needs no change. */
export const compactSheetOptionsFor = sheetOptionsFor;

export function SheetContent({
  title,
  children,
  footer,
  action,
  tall = false,
}: {
  title: string;
  children: ReactNode;
  /** The sheet's one primary action, pinned to the bottom. */
  footer?: ReactNode;
  /** A small control at the end of the title row, such as Clear. */
  action?: ReactNode;
  /** A long list: it opens at the maximum height, so it does not change size while it is searched or loads. */
  tall?: boolean;
  /** Accepted and not needed: every sheet is as tall as its content. */
  compact?: boolean;
}) {
  const styles = useStyles();
  const close = useClose();
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardHeight();
  const { sizeClass, height } = useSizeClass();
  // The height the content takes with no keyboard: what the system moves when the keyboard opens.
  const natural = useRef(0);

  const wide = isWide(sizeClass);
  const ios = Platform.OS === 'ios';
  const padTop = insets.top + space[4];
  const padBottom = Math.max(insets.bottom, keyboardPadding(keyboard, insets.bottom)) + space[4];
  const dialogMax = dialogMaxHeight(height, padTop, padBottom);
  const sheet = sheetSize({
    window: height,
    top: insets.top,
    bottom: insets.bottom,
    ios,
    keyboard,
    natural: natural.current,
    tall,
  });
  const fixed = wide ? tall : sheet.height !== undefined;
  // Below the last thing on a phone: the safe area plus 16. iOS adds the safe area itself under a sheet of this kind.
  const bottom = wide ? space[5] : (ios ? 0 : insets.bottom) + space[4];

  // One tree for both layouts: only styles and the backdrop change. Two different trees would unmount the content when
  // the window crosses 600 pt with the sheet open (rotation, a fold, split-screen) and lose focus, the cursor and the
  // scroll position of whatever is inside. Keep the element types and their order the same in both cases.
  // Wide: a dimmed screen, tap outside to close, and the card lifted above the keyboard (also a floating one).
  return (
    <View
      style={
        wide
          ? [
              styles.scrim,
              {
                paddingTop: padTop,
                paddingBottom: padBottom,
                paddingStart: insets.left + space[4],
                paddingEnd: insets.right + space[4],
              },
            ]
          : styles.page
      }
    >
      {wide ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('common.close')}
          onPress={close}
          style={StyleSheet.absoluteFill}
        />
      ) : null}
      <View
        accessibilityViewIsModal={wide}
        onLayout={(e) => {
          if (!wide && keyboard === 0) natural.current = e.nativeEvent.layout.height;
        }}
        style={
          wide
            ? [styles.dialog, { maxHeight: dialogMax, height: tall ? dialogMax : undefined }]
            : sheet
        }
      >
        <View style={styles.titleRow}>
          <Text variant="section" style={styles.title}>
            {title}
          </Text>
          {action}
        </View>
        <ScrollView
          style={[styles.scroll, fixed && styles.fill]}
          contentContainerStyle={[styles.content, !footer && { paddingBottom: bottom }]}
          keyboardShouldPersistTaps="handled"
          nestedScrollEnabled
        >
          {children}
        </ScrollView>
        {footer ? <View style={[styles.footer, { paddingBottom: bottom }]}>{footer}</View> : null}
      </View>
    </View>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    page: { backgroundColor: colors.panel },
    titleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: space[3],
      paddingTop: space[5],
      paddingHorizontal: space[5],
      paddingBottom: space[4],
    },
    title: { flex: 1 },
    // Only the content gives way when the sheet reaches its limit: title and buttons stay.
    scroll: { flexGrow: 0, flexShrink: 1 },
    fill: { flexGrow: 1 },
    content: { paddingHorizontal: space[5], gap: space[4] },
    footer: { paddingHorizontal: space[5], paddingTop: space[4], gap: space[2] },
    scrim: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.scrim,
    },
    dialog: {
      width: '100%',
      maxWidth: DIALOG_MAX_WIDTH,
      // React Native views do not shrink by default; this one must, or a tall card spills out of the scrim's padding.
      flexShrink: 1,
      backgroundColor: colors.panel,
      borderRadius: radius.panel,
      borderWidth: 1,
      borderColor: colors.line,
      overflow: 'hidden',
    },
  }),
);
