import type { NativeStackNavigationOptions } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { keyboardPadding } from '../../lib/a11y/keyboard-padding.ts';
import { useKeyboardHeight } from '../../lib/a11y/use-keyboard-height.ts';
import { t } from '../../lib/i18n/index.ts';
import { dialogMaxHeight } from '../../lib/layout/dialog.ts';
import { DIALOG_MAX_WIDTH, isWide, type SizeClass } from '../../lib/layout/size-class.ts';
import { useSizeClass } from '../../lib/layout/use-size-class.ts';
import { useClose } from '../../lib/nav/use-close.ts';
import { type Colors, radius, space } from '../../theme/theme.ts';
import { themed } from '../../theme/theme-context.tsx';
import { Text } from '../ui/text.tsx';

// Bottom sheets are native form sheets of the router (M1 spec D4): system drag to dismiss, detents, a grabber.
// A route opts in with `options={sheetOptionsFor(sizeClass, colors)}` on its <Stack.Screen>; the content goes in <SheetContent>.
// M9: from 600 pt wide a sheet is a centred dialog (max 480 pt) over a dimmed screen instead of a bottom sheet that
// would stretch across a tablet. If a platform needs a fallback later it changes here only.
export const sheetOptions = (colors: Colors): NativeStackNavigationOptions => ({
  presentation: 'formSheet',
  headerShown: false,
  sheetGrabberVisible: true,
  // One tall detent: the screens library sizes a sheet's content for its tallest detent, so at a half-height one the pinned
  // action button sat below the visible part and needed a scroll. At 90 % the footer is always on screen.
  sheetAllowedDetents: [0.9],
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

/** A short sheet (a confirmation, a few options): as tall as its content, not 90 % of the screen with a gap in the middle. */
export const compactSheetOptionsFor = (
  sizeClass: SizeClass,
  colors: Colors,
): NativeStackNavigationOptions =>
  isWide(sizeClass)
    ? dialogOptions
    : { ...sheetOptions(colors), sheetAllowedDetents: 'fitToContents' };

export const sheetOptionsFor = (
  sizeClass: SizeClass,
  colors: Colors,
): NativeStackNavigationOptions => (isWide(sizeClass) ? dialogOptions : sheetOptions(colors));

export function SheetContent({
  title,
  children,
  footer,
  action,
  compact = false,
}: {
  title: string;
  children: ReactNode;
  /** The sheet's one primary action, pinned to the bottom. */
  footer?: ReactNode;
  /** A small control at the end of the title row, such as Clear. */
  action?: ReactNode;
  /** Pair with `compactSheetOptionsFor` on the route: the body takes its content's height instead of filling the sheet. */
  compact?: boolean;
}) {
  const styles = useStyles();
  const close = useClose();
  const insets = useSafeAreaInsets();
  const keyboard = keyboardPadding(useKeyboardHeight(), insets.bottom);
  const { sizeClass, height } = useSizeClass();

  const wide = isWide(sizeClass);
  const padTop = insets.top + space[4];
  const padBottom = Math.max(insets.bottom, keyboard) + space[4];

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
          : [compact ? styles.pageFit : styles.page, { paddingBottom: keyboard }]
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
        style={
          wide
            ? [styles.dialog, { maxHeight: dialogMaxHeight(height, padTop, padBottom) }]
            : compact
              ? undefined
              : styles.sheetBody
        }
      >
        <ScrollView
          style={wide ? styles.dialogScroll : undefined}
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.titleRow}>
            <Text variant="section" style={styles.title}>
              {title}
            </Text>
            {action}
          </View>
          {children}
        </ScrollView>
        {footer ? (
          <View
            style={[
              styles.footer,
              wide ? styles.dialogFooter : { paddingBottom: space[4] + insets.bottom },
            ]}
          >
            {footer}
          </View>
        ) : null}
      </View>
    </View>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    page: { flex: 1, backgroundColor: colors.panel },
    pageFit: { backgroundColor: colors.panel },
    sheetBody: { flex: 1 },
    content: { padding: space[5], gap: space[4] },
    titleRow: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
    title: { flex: 1 },
    footer: { paddingHorizontal: space[5], paddingTop: space[3], gap: space[2] },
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
    dialogScroll: { flexGrow: 0, flexShrink: 1 },
    dialogFooter: { paddingBottom: space[5] },
  }),
);
